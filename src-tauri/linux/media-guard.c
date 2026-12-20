/*
 * The WebKit web extension that keeps GStreamer in Glyph's web processes off
 * local URIs.
 *
 * A remote file can switch a media element to another URI inside GStreamer: a
 * QuickTime reference movie names one, and playbin follows it before WebKit
 * checks it, to any scheme a GStreamer source handles (file://, fd://,
 * v4l2://, ...). A legacy hlsdemux playlist can name such a URI as a segment.
 * WebKit itself hands GStreamer media only on the schemes below, so every other
 * scheme a plugin's source claims is claimed here first, by an element that
 * outranks every plugin and refuses to start.
 *
 * WebKit loads this file into each web process of a context whose
 * web-extensions directory holds it (see src/media_guard.rs), before the
 * process loads any page.
 */
#include <gst/gst.h>

/* The schemes WebKit plays media from (GStreamerCommon.cpp's
 * isProtocolAllowed, without file, and without mediasourceblob and mediastream,
 * which only WebKit's own sources claim), and appsrc, which WebKit's own
 * pipelines build. */
static const gchar *const webkit_schemes[] = {
  "http", "https", "blob", "data", "appsrc", NULL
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

static gboolean
is_webkit_scheme (const gchar * scheme)
{
  for (const gchar * const *s = webkit_schemes; *s; s++)
    if (g_ascii_strcasecmp (scheme, *s) == 0)
      return TRUE;
  return FALSE;
}

/* Every scheme a plugin's source claims, other than WebKit's. The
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

      if (is_webkit_scheme (scheme)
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
webkit_web_extension_initialize (gpointer extension)
{
  (void) extension;
  if (guarded_schemes || !gst_init_check (NULL, NULL, NULL))
    return;
  guarded_schemes = collect_guarded_schemes ();
  /* Above every rank a plugin registers, WebKit's own PRIMARY + 100
   * included, so gst_element_make_from_uri picks this element first. */
  gst_element_register (NULL, "glyphuriguard", G_MAXINT,
      glyph_uri_guard_get_type ());
}
