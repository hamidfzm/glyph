/*
 * The WebKit web extension that keeps GStreamer in Glyph's web processes off
 * local files, except those the app opens for it.
 *
 * A remote file can switch a media element to another URI inside GStreamer: a
 * QuickTime reference movie names one, and playbin follows it before WebKit
 * checks it, to any scheme a GStreamer source handles (file://, fd://,
 * v4l2://, ...). A legacy hlsdemux playlist can name such a URI as a segment.
 * WebKit itself hands GStreamer media only on the schemes below, so every other
 * scheme a plugin's source claims is claimed here first, by an element that
 * outranks every plugin and refuses to start.
 *
 * asset:// is how a page names a local file. WebKit hands media on it straight
 * to GStreamer too, past the app's asset protocol handler and the scope check
 * there, so it is claimed here by a source that opens nothing itself: it asks
 * the app, which checks the URI and replies with the open file.
 *
 * WebKit loads this file into each web process of a context whose
 * web-extensions directory holds it (see src/media_guard.rs), before the
 * process loads any page.
 */
#include <errno.h>
#include <sys/stat.h>
#include <unistd.h>

#include <gio/gunixfdlist.h>
#include <gst/base/gstbasesrc.h>
#include <gst/gst.h>
#include <webkit2/webkit-web-extension.h>

static WebKitWebExtension *web_extension;

/* The schemes WebKit plays media from (GStreamerCommon.cpp's
 * isProtocolAllowed, without file, and without mediasourceblob and mediastream,
 * which only WebKit's own sources claim), appsrc, which WebKit's own pipelines
 * build, and asset, which GlyphAssetSrc below claims. */
static const gchar *const unguarded_schemes[] = {
  "http", "https", "blob", "data", "appsrc", "asset", NULL
};

static gchar **guarded_schemes;

typedef struct
{
  GstElement parent;
  gchar *uri;
} GlyphUriGuard;

typedef struct
{
  GstElementClass parent_class;
} GlyphUriGuardClass;

static void glyph_uri_guard_handler_init (gpointer iface, gpointer data);

G_DEFINE_TYPE_WITH_CODE (GlyphUriGuard, glyph_uri_guard, GST_TYPE_ELEMENT,
    G_IMPLEMENT_INTERFACE (GST_TYPE_URI_HANDLER,
        glyph_uri_guard_handler_init));

static GstStateChangeReturn
glyph_uri_guard_change_state (GstElement * element, GstStateChange transition)
{
  if (transition == GST_STATE_CHANGE_NULL_TO_READY) {
    GST_ELEMENT_ERROR (element, RESOURCE, NOT_AUTHORIZED,
        ("Media plays only from the schemes WebKit hands GStreamer"),
        ("refused %s", GST_STR_NULL (((GlyphUriGuard *) element)->uri)));
    return GST_STATE_CHANGE_FAILURE;
  }
  return GST_ELEMENT_CLASS (glyph_uri_guard_parent_class)->change_state
      (element, transition);
}

static void
glyph_uri_guard_finalize (GObject * object)
{
  g_free (((GlyphUriGuard *) object)->uri);
  G_OBJECT_CLASS (glyph_uri_guard_parent_class)->finalize (object);
}

static void
glyph_uri_guard_class_init (GlyphUriGuardClass * klass)
{
  GstElementClass *element_class = GST_ELEMENT_CLASS (klass);

  G_OBJECT_CLASS (klass)->finalize = glyph_uri_guard_finalize;
  element_class->change_state = glyph_uri_guard_change_state;
  gst_element_class_set_static_metadata (element_class, "Glyph URI guard",
      "Source", "Refuses every URI WebKit does not hand GStreamer", "Glyph");
}

static void
glyph_uri_guard_init (GlyphUriGuard * self)
{
  (void) self;
}

static GstURIType
glyph_uri_guard_uri_type (GType type)
{
  (void) type;
  return GST_URI_SRC;
}

static const gchar *const *
glyph_uri_guard_protocols (GType type)
{
  (void) type;
  return (const gchar * const *) guarded_schemes;
}

static gchar *
glyph_uri_guard_get_uri (GstURIHandler * handler)
{
  return g_strdup (((GlyphUriGuard *) handler)->uri);
}

/* Accepts every URI it is offered: gst_element_make_from_uri tries the next
 * source when one refuses, so refusing here would hand the URI to filesrc. */
static gboolean
glyph_uri_guard_set_uri (GstURIHandler * handler, const gchar * uri,
    GError ** error)
{
  GlyphUriGuard *self = (GlyphUriGuard *) handler;

  (void) error;
  g_free (self->uri);
  self->uri = g_strdup (uri);
  return TRUE;
}

static void
glyph_uri_guard_handler_init (gpointer iface, gpointer data)
{
  GstURIHandlerInterface *handler = iface;

  (void) data;
  handler->get_type = glyph_uri_guard_uri_type;
  handler->get_protocols = glyph_uri_guard_protocols;
  handler->get_uri = glyph_uri_guard_get_uri;
  handler->set_uri = glyph_uri_guard_set_uri;
}

/* The asset:// source: reads the file the app opened for its URI. */
typedef struct
{
  GstBaseSrc parent;
  gchar *uri;
  /* Under the object lock, since the app's answer arrives on the main thread:
   * the start being waited for, and the file it got. */
  guint start;
  gint fd;
  guint64 size;
} GlyphAssetSrc;

typedef struct
{
  GstBaseSrcClass parent_class;
} GlyphAssetSrcClass;

typedef struct
{
  GlyphAssetSrc *src;
  gchar *uri;
  guint start;
} GlyphOpenRequest;

static void glyph_asset_src_handler_init (gpointer iface, gpointer data);

G_DEFINE_TYPE_WITH_CODE (GlyphAssetSrc, glyph_asset_src, GST_TYPE_BASE_SRC,
    G_IMPLEMENT_INTERFACE (GST_TYPE_URI_HANDLER,
        glyph_asset_src_handler_init));

static GstStaticPadTemplate glyph_asset_src_template =
GST_STATIC_PAD_TEMPLATE ("src", GST_PAD_SRC, GST_PAD_ALWAYS,
    GST_STATIC_CAPS_ANY);

static void
glyph_asset_src_refuse (GlyphAssetSrc * self)
{
  /* Without the URI: it holds the key the app checks. */
  GST_ELEMENT_ERROR (self, RESOURCE, NOT_AUTHORIZED,
      ("The app did not open this file"), (NULL));
}

static void
glyph_asset_src_opened (GObject * extension, GAsyncResult * result,
    gpointer data)
{
  GlyphOpenRequest *request = data;
  GlyphAssetSrc *self = request->src;
  WebKitUserMessage *reply =
      webkit_web_extension_send_message_to_context_finish (WEBKIT_WEB_EXTENSION
      (extension), result, NULL);
  GUnixFDList *files = reply ? webkit_user_message_get_fd_list (reply) : NULL;
  struct stat info;
  gint fd = -1;
  gboolean waiting;

  if (files && g_unix_fd_list_get_length (files) > 0)
    fd = g_unix_fd_list_get (files, 0, NULL);
  if (fd >= 0 && fstat (fd, &info) != 0) {
    close (fd);
    fd = -1;
  }

  GST_OBJECT_LOCK (self);
  waiting = self->start == request->start;
  if (waiting && fd >= 0) {
    self->fd = fd;
    self->size = info.st_size;
  }
  GST_OBJECT_UNLOCK (self);

  if (!waiting) {
    /* Stopped, and perhaps started again, since it asked. */
    if (fd >= 0)
      close (fd);
  } else if (fd >= 0) {
    gst_base_src_start_complete (GST_BASE_SRC (self), GST_FLOW_OK);
  } else {
    glyph_asset_src_refuse (self);
    gst_base_src_start_complete (GST_BASE_SRC (self), GST_FLOW_ERROR);
  }
  g_clear_object (&reply);
  gst_object_unref (self);
  g_free (request->uri);
  g_free (request);
}

/* WebKit's API is for the main thread alone. */
static gboolean
glyph_asset_src_ask (gpointer data)
{
  GlyphOpenRequest *request = data;

  webkit_web_extension_send_message_to_context (web_extension,
      webkit_user_message_new ("glyph-open-media",
          g_variant_new_string (request->uri)), NULL, glyph_asset_src_opened,
      request);
  return G_SOURCE_REMOVE;
}

/* Returns before the file is open (gst_base_src_set_async), because the main
 * thread, which the answer arrives on, may be the one starting the source. */
static gboolean
glyph_asset_src_start (GstBaseSrc * base)
{
  GlyphAssetSrc *self = (GlyphAssetSrc *) base;
  GlyphOpenRequest *request;

  /* A redirect's URI is whatever bytes the remote file holds. */
  if (!web_extension || !self->uri || !g_utf8_validate (self->uri, -1, NULL)) {
    glyph_asset_src_refuse (self);
    return FALSE;
  }
  request = g_new (GlyphOpenRequest, 1);
  request->src = gst_object_ref (self);
  request->uri = g_strdup (self->uri);
  GST_OBJECT_LOCK (self);
  request->start = self->start;
  GST_OBJECT_UNLOCK (self);
  g_main_context_invoke (NULL, glyph_asset_src_ask, request);
  return TRUE;
}

static gboolean
glyph_asset_src_stop (GstBaseSrc * base)
{
  GlyphAssetSrc *self = (GlyphAssetSrc *) base;
  gint fd;

  GST_OBJECT_LOCK (self);
  self->start++;
  fd = self->fd;
  self->fd = -1;
  GST_OBJECT_UNLOCK (self);
  if (fd >= 0)
    close (fd);
  return TRUE;
}

static gboolean
glyph_asset_src_is_seekable (GstBaseSrc * base)
{
  (void) base;
  return TRUE;
}

static gboolean
glyph_asset_src_get_size (GstBaseSrc * base, guint64 * size)
{
  GlyphAssetSrc *self = (GlyphAssetSrc *) base;
  gboolean open;

  GST_OBJECT_LOCK (self);
  open = self->fd >= 0;
  *size = self->size;
  GST_OBJECT_UNLOCK (self);
  return open;
}

/* Needs no lock: the base class waits for reads to end before the stop that
 * closes the descriptor. A read before the file is open fails. */
static GstFlowReturn
glyph_asset_src_fill (GstBaseSrc * base, guint64 offset, guint length,
    GstBuffer * buffer)
{
  GlyphAssetSrc *self = (GlyphAssetSrc *) base;
  GstMapInfo map;
  gssize count;

  if (!gst_buffer_map (buffer, &map, GST_MAP_WRITE))
    return GST_FLOW_ERROR;
  do
    count = pread (self->fd, map.data, length, offset);
  while (count < 0 && errno == EINTR);
  gst_buffer_unmap (buffer, &map);
  if (count < 0) {
    GST_ELEMENT_ERROR (self, RESOURCE, READ, (NULL), GST_ERROR_SYSTEM);
    return GST_FLOW_ERROR;
  }
  if (count == 0)
    return GST_FLOW_EOS;
  gst_buffer_resize (buffer, 0, count);
  GST_BUFFER_OFFSET (buffer) = offset;
  GST_BUFFER_OFFSET_END (buffer) = offset + count;
  return GST_FLOW_OK;
}

/* Offers both modes without the base class's look at the started source: that
 * waits for the start, on the thread the start may need. A demuxer seeks well
 * only when it pulls. What pulls first, typefind, asks for the length before it
 * reads, on its own thread, so that is where the file is waited for: never on
 * the main thread, which the answer arrives on. */
static gboolean
glyph_asset_src_query (GstBaseSrc * base, GstQuery * query)
{
  if (GST_QUERY_TYPE (query) == GST_QUERY_SCHEDULING) {
    gst_query_set_scheduling (query, GST_SCHEDULING_FLAG_SEEKABLE, 1, -1, 0);
    gst_query_add_scheduling_mode (query, GST_PAD_MODE_PULL);
    gst_query_add_scheduling_mode (query, GST_PAD_MODE_PUSH);
    return TRUE;
  }
  if (GST_QUERY_TYPE (query) == GST_QUERY_DURATION
      && !g_main_context_is_owner (NULL))
    gst_base_src_start_wait (base);
  return GST_BASE_SRC_CLASS (glyph_asset_src_parent_class)->query (base, query);
}

static void
glyph_asset_src_finalize (GObject * object)
{
  g_free (((GlyphAssetSrc *) object)->uri);
  G_OBJECT_CLASS (glyph_asset_src_parent_class)->finalize (object);
}

static void
glyph_asset_src_class_init (GlyphAssetSrcClass * klass)
{
  GstElementClass *element_class = GST_ELEMENT_CLASS (klass);
  GstBaseSrcClass *base_class = GST_BASE_SRC_CLASS (klass);

  G_OBJECT_CLASS (klass)->finalize = glyph_asset_src_finalize;
  gst_element_class_add_static_pad_template (element_class,
      &glyph_asset_src_template);
  gst_element_class_set_static_metadata (element_class, "Glyph asset source",
      "Source", "Reads a file the app opened", "Glyph");
  base_class->start = glyph_asset_src_start;
  base_class->stop = glyph_asset_src_stop;
  base_class->is_seekable = glyph_asset_src_is_seekable;
  base_class->get_size = glyph_asset_src_get_size;
  base_class->fill = glyph_asset_src_fill;
  base_class->query = glyph_asset_src_query;
}

static void
glyph_asset_src_init (GlyphAssetSrc * self)
{
  self->fd = -1;
  gst_base_src_set_async (GST_BASE_SRC (self), TRUE);
  gst_base_src_set_blocksize (GST_BASE_SRC (self), 64 * 1024);
}

static const gchar *const *
glyph_asset_src_protocols (GType type)
{
  static const gchar *const protocols[] = { "asset", NULL };

  (void) type;
  return protocols;
}

static gchar *
glyph_asset_src_get_uri (GstURIHandler * handler)
{
  return g_strdup (((GlyphAssetSrc *) handler)->uri);
}

/* Accepts every URI, as the guard does, so none goes on to another source. */
static gboolean
glyph_asset_src_set_uri (GstURIHandler * handler, const gchar * uri,
    GError ** error)
{
  GlyphAssetSrc *self = (GlyphAssetSrc *) handler;

  (void) error;
  g_free (self->uri);
  self->uri = g_strdup (uri);
  return TRUE;
}

static void
glyph_asset_src_handler_init (gpointer iface, gpointer data)
{
  GstURIHandlerInterface *handler = iface;

  (void) data;
  handler->get_type = glyph_uri_guard_uri_type;
  handler->get_protocols = glyph_asset_src_protocols;
  handler->get_uri = glyph_asset_src_get_uri;
  handler->set_uri = glyph_asset_src_set_uri;
}

/* Adds asset to the schemes WebKit hands GStreamer, a list it reads from here
 * at every load. Set in this process, so one without the guard never has it. */
static void
allow_asset_media (void)
{
  const gchar *variable = "WEBKIT_GST_ALLOWED_URI_PROTOCOLS";
  const gchar *schemes = g_getenv (variable);
  gchar *with_asset = g_strconcat (schemes ? schemes : "", ",asset", NULL);

  g_setenv (variable, with_asset, TRUE);
  g_free (with_asset);
}

/* WebKit starts every player with autoaudiosink and crashes the page where
 * GStreamer has none, as in the AppImage, which carries no plugins. With an
 * empty bin in its place the player reports an error instead. */
static void
ensure_audio_sink (void)
{
  GstElementFactory *sink = gst_element_factory_find ("autoaudiosink");

  if (sink)
    gst_object_unref (sink);
  else
    gst_element_register (NULL, "autoaudiosink", GST_RANK_NONE, GST_TYPE_BIN);
}

static gboolean
is_unguarded_scheme (const gchar * scheme)
{
  for (const gchar * const *s = unguarded_schemes; *s; s++)
    if (g_ascii_strcasecmp (scheme, *s) == 0)
      return TRUE;
  return FALSE;
}

/* Every scheme a plugin's source claims, other than the unguarded ones. The
 * registry lists them without loading any plugin. Sources registered without
 * a plugin file are WebKit's own (webkitwebsrc and the like), so they are
 * left alone. */
static gchar **
collect_guarded_schemes (void)
{
  GPtrArray *schemes = g_ptr_array_new ();
  GList *features = gst_registry_get_feature_list (gst_registry_get (),
      GST_TYPE_ELEMENT_FACTORY);

  for (GList * l = features; l; l = l->next) {
    GstElementFactory *factory = l->data;
    const gchar *const *protocols;

    if (gst_element_factory_get_uri_type (factory) != GST_URI_SRC
        || gst_plugin_feature_get_plugin_name (GST_PLUGIN_FEATURE (factory))
        == NULL)
      continue;
    protocols = gst_element_factory_get_uri_protocols (factory);
    for (; protocols && *protocols; protocols++) {
      gchar *scheme = g_ascii_strdown (*protocols, -1);

      if (is_unguarded_scheme (scheme)
          || g_ptr_array_find_with_equal_func (schemes, scheme, g_str_equal,
              NULL))
        g_free (scheme);
      else
        g_ptr_array_add (schemes, scheme);
    }
  }
  gst_plugin_feature_list_free (features);
  g_ptr_array_add (schemes, NULL);
  return (gchar **) g_ptr_array_free (schemes, FALSE);
}

/* WebKit's entry point for a web extension, and the one symbol the build
 * exports (GLib before 2.76 defines G_MODULE_EXPORT as nothing outside
 * Windows). A GStreamer that fails to start here fails again when WebKit
 * starts it, and then no media plays at all. */
__attribute__ ((visibility ("default"))) void
webkit_web_extension_initialize (WebKitWebExtension * extension)
{
  if (guarded_schemes || !gst_init_check (NULL, NULL, NULL))
    return;
  web_extension = extension ? g_object_ref (extension) : NULL;
  guarded_schemes = collect_guarded_schemes ();
  /* Above every rank a plugin registers, WebKit's own PRIMARY + 100
   * included, so gst_element_make_from_uri picks this element first. */
  gst_element_register (NULL, "glyphuriguard", G_MAXINT,
      glyph_uri_guard_get_type ());
  if (gst_element_register (NULL, "glyphassetsrc", G_MAXINT,
          glyph_asset_src_get_type ()))
    allow_asset_media ();
  ensure_audio_sink ();
}
