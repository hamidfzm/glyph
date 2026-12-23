import { useCallback, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RenderError } from "@/components/RenderError";
import { EmbedContext, type EmbedContextValue, useEmbedContext } from "@/contexts/EmbedContext";
import { LightboxContext } from "@/contexts/LightboxContext";
import { LightboxProvider } from "@/contexts/LightboxProvider";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import { useWorkspaceRoot } from "@/contexts/TabsContext";
import { useHighlightPlugin } from "@/hooks/useHighlightPlugin";
import { useLazyMarkdownPlugins } from "@/hooks/useLazyMarkdownPlugins";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { useRemarkPlugins } from "@/hooks/useRemarkPlugins";
import { useSettings } from "@/hooks/useSettings";
import { useWikilinkResolutions } from "@/hooks/useWikilinkResolutions";
import type { FencedBlock } from "@/lib/fencedBlockEdit";
import { parseFrontmatter } from "@/lib/frontmatter";
import { buildRehypePlugins } from "@/lib/markdown/pipeline";
import { resolveWorkspacePath } from "@/lib/relativePath";
import { CodeBlockComponent } from "./CodeBlockComponent";
import { DivComponent } from "./DivComponent";
import { FrontmatterBlock } from "./FrontmatterBlock";
import { useImageComponent, useSvgImageComponent } from "./ImageComponent";
import { LinkComponent, type LinkComponentProps } from "./LinkComponent";
import { MarkdownHeading } from "./MarkdownHeading";
import { useAudioComponent, useMediaSourceComponent, useVideoComponent } from "./MediaComponent";
import { TableComponent } from "./TableComponent";
import { TaskListItem } from "./TaskListItem";

interface MarkdownContentProps {
  content: string;
  filePath?: string;
  workspaceFiles?: string[];
  onOpenWikilink?: (path: string, heading?: string) => void;
  /** Open a workspace document by absolute path (used for resolved relative links). */
  onOpenRelativeFile?: (path: string) => void;
  onTaskToggle?: (line: number) => void;
  /** Save a plugin-rendered fenced block; only the document's own viewer passes it. */
  onFencedBlockEdit?: (block: FencedBlock, code: string) => Promise<boolean>;
  /** Render a YAML frontmatter block when present. Defaults to true. */
  showFrontmatter?: boolean;
  /** Stamp `data-line` on top-level blocks, for split view scroll sync. */
  sourceLines?: boolean;
  /** Zoomable images and expandable tables. Defaults to true. */
  lightbox?: boolean;
  /** How deep in another document this one is embedded; see `rehypeDepthLimit`. */
  depth?: number;
  /** How many costly layouts it is embedded in; see `rehypeLayoutLimit`. */
  layouts?: number;
}

// The markdown rendering core: frontmatter block + ReactMarkdown wired up with
// the full plugin/component set (GFM, alerts, wikilinks, syntax highlighting,
// sanitized raw HTML, and whatever plugins contribute). Extracted from
// MarkdownViewer so the document viewer and what plugins mount (notebook cells)
// render identically. Owns no scroll container or search; callers provide those.
export function MarkdownContent({
  content,
  filePath,
  workspaceFiles,
  onOpenWikilink,
  onOpenRelativeFile,
  onTaskToggle,
  onFencedBlockEdit,
  showFrontmatter = true,
  sourceLines = false,
  lightbox = true,
  depth = 0,
  layouts = 0,
}: MarkdownContentProps) {
  const workspaceRoot = useWorkspaceRoot();
  // Extend the ancestor embed chain with this document's file so a nested
  // embed that points back at an already-rendering file is caught as a cycle.
  const parentEmbed = useEmbedContext();
  const embedValue = useMemo<EmbedContextValue>(() => {
    const base = parentEmbed.chain;
    const chain = filePath && !base.includes(filePath) ? [...base, filePath] : base;
    return { workspaceFiles, onOpenWikilink, chain };
  }, [parentEmbed.chain, filePath, workspaceFiles, onOpenWikilink]);
  const { settings } = useSettings();
  const highlightPlugin = useHighlightPlugin(content);
  // Plugin-contributed rehype plugins, appended to the built-in pipeline.
  const plugins = usePluginsOptional();
  const pluginRehypeEntries = useRegistryEntries(plugins?.rehypePlugins ?? null);
  const pluginRehype = useLazyMarkdownPlugins(pluginRehypeEntries, content);
  const frontmatter = useMemo(
    () => (showFrontmatter ? parseFrontmatter(content) : null),
    [content, showFrontmatter],
  );

  const ImageComponent = useImageComponent(filePath);
  const SvgImageComponent = useSvgImageComponent(filePath);
  const VideoComponent = useVideoComponent(filePath);
  const AudioComponent = useAudioComponent(filePath);
  const MediaSourceComponent = useMediaSourceComponent(filePath);

  // Resolve a relative link against this document's directory and open it only
  // when it stays inside the opened workspace. Gating on workspaceRoot keeps
  // single-file mode a no-op (the callback is never wired up there). A trailing
  // `#heading` is dropped during resolution: cross-file heading scroll isn't
  // wired up yet, matching wikilink behavior (see TabContent's open handler).
  const handleOpenRelativeFile = useCallback(
    (href: string) => {
      if (!filePath || !workspaceRoot || !onOpenRelativeFile) return;
      const resolved = resolveWorkspacePath(filePath, href, workspaceRoot);
      if (resolved) onOpenRelativeFile(resolved);
    },
    [filePath, workspaceRoot, onOpenRelativeFile],
  );

  // Resolved up front because the pipeline below is synchronous; the file list
  // stays for the embed and preview gates, which ask about membership only.
  const { resolutions, pending: resolutionsPending } = useWikilinkResolutions(
    content,
    filePath,
    settings.markdown.wikilinks !== false,
  );

  const rehypePlugins = useMemo(
    () =>
      buildRehypePlugins({
        highlightPlugin,
        extra: pluginRehype,
        sourceLines,
        mountDepth: depth,
        mountLayouts: layouts,
      }),
    [highlightPlugin, pluginRehype, sourceLines, depth, layouts],
  );

  const remarkPlugins = useRemarkPlugins(content, { resolutions, resolutionsPending });

  const LinkWithWikilink = useCallback(
    (props: LinkComponentProps) => (
      <LinkComponent
        {...props}
        onOpenWikilink={onOpenWikilink}
        onOpenRelativeFile={workspaceRoot ? handleOpenRelativeFile : undefined}
      />
    ),
    [onOpenWikilink, handleOpenRelativeFile, workspaceRoot],
  );

  const TaskListLi = useCallback(
    (props: React.ComponentProps<typeof TaskListItem>) => (
      <TaskListItem {...props} onTaskToggle={onTaskToggle} />
    ),
    [onTaskToggle],
  );

  const CodeBlock = useCallback(
    (props: React.ComponentProps<typeof CodeBlockComponent>) => (
      <CodeBlockComponent {...props} onFencedBlockEdit={onFencedBlockEdit} />
    ),
    [onFencedBlockEdit],
  );

  // Here and not around the hosts, so a split view keeps its editor and a
  // notebook or board loses only the cell or card that threw.
  const body = (
    <ErrorBoundary
      fallback={<RenderError />}
      resetKeys={[content, filePath, remarkPlugins, rehypePlugins]}
    >
      {frontmatter && <FrontmatterBlock data={frontmatter} />}
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          a: LinkWithWikilink,
          img: ImageComponent,
          image: SvgImageComponent,
          video: VideoComponent,
          audio: AudioComponent,
          source: MediaSourceComponent,
          pre: CodeBlock,
          li: TaskListLi,
          div: DivComponent,
          table: TableComponent,
          h1: MarkdownHeading,
          h2: MarkdownHeading,
          h3: MarkdownHeading,
          h4: MarkdownHeading,
          h5: MarkdownHeading,
          h6: MarkdownHeading,
        }}
      >
        {content}
      </ReactMarkdown>
    </ErrorBoundary>
  );

  return (
    <EmbedContext.Provider value={embedValue}>
      {lightbox ? (
        <LightboxProvider>{body}</LightboxProvider>
      ) : (
        // Null, not absent: a portaled host (a hover preview) still sits under
        // the document's provider in the React tree.
        <LightboxContext.Provider value={null}>{body}</LightboxContext.Provider>
      )}
    </EmbedContext.Provider>
  );
}
