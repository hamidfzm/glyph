import type { Options } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeSlug from "rehype-slug";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import { remarkAlert } from "remark-github-blockquote-alert";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { type PluggableList, unified } from "unified";
import { markdownSanitizeSchema } from "@/components/markdown/sanitizeSchema";
import { rehypeDepthLimit } from "@/lib/markdown/rehypeDepthLimit";
import { rehypeLayoutLimit } from "@/lib/markdown/rehypeLayoutLimit";
import { rehypeSourceLines } from "@/lib/markdown/rehypeSourceLines";
import { remarkNestingLimit } from "@/lib/markdown/remarkNestingLimit";
import type { MarkdownPlugin } from "@/lib/plugins/types";
import type { MarkdownSettings } from "@/lib/settings";
import { remarkWikilink } from "@/lib/wikilink";

// The markdown remark/rehype pipeline, built outside the render tree so the
// plugin order lives in one documented place and the renderer component shrinks
// to "feed me a processor, give me output" (#225). Pure and React-independent:
// the lazily-loaded highlight plugin and plugin-contributed extras are
// passed in already resolved, not fetched here.

export type RemarkPlugins = NonNullable<Options["remarkPlugins"]>;
type RehypePlugins = NonNullable<Options["rehypePlugins"]>;

export interface RemarkPipelineOptions {
  /** Where each wikilink target resolves; see `WikilinkPluginOptions`. */
  resolutions?: ReadonlyMap<string, string | null>;
  /** The index has not answered for this document yet; see
   *  `WikilinkPluginOptions`. */
  resolutionsPending?: boolean;
  /**
   * Which optional syntax extensions are on (Settings → Markdown). Omitted
   * features default to on, so callers without settings (tests, notebook
   * cells) keep the full pipeline. Frontmatter always parses: the metadata
   * block is a document property, not a syntax extension.
   */
  features?: Partial<MarkdownSettings>;
  /**
   * Emoji-shortcode plugin, lazily loaded only when the document contains a
   * `:name:` code (and the emoji toggle is on; callers gate the load).
   */
  gemojiPlugin?: MarkdownPlugin | null;
  /** Plugin-contributed remark plugins, appended after the built-ins. */
  extra?: readonly MarkdownPlugin[];
}

export function buildRemarkPlugins({
  resolutions,
  resolutionsPending,
  features = {},
  gemojiPlugin,
  extra = [],
}: RemarkPipelineOptions): RemarkPlugins {
  const plugins: RemarkPlugins = [remarkNestingLimit, remarkFrontmatter];
  if (features.gfm !== false) plugins.push(remarkGfm);
  if (gemojiPlugin) plugins.push(gemojiPlugin);
  if (features.alerts !== false) plugins.push(remarkAlert);
  if (features.wikilinks !== false) {
    plugins.push([remarkWikilink, { resolutions, pending: resolutionsPending }]);
  }
  plugins.push(...extra);
  return plugins;
}

export interface RehypePipelineOptions {
  /** Syntax-highlight plugin, lazily loaded only when the document has code. */
  highlightPlugin?: MarkdownPlugin | null;
  /** Plugin-contributed rehype plugins, appended after the built-ins. */
  extra?: readonly MarkdownPlugin[];
  /** Stamp `data-line` on top-level blocks, for split view scroll sync. */
  sourceLines?: boolean;
  /** Refuse a document too deep to mount at this depth; see `rehypeDepthLimit`. */
  mountDepth?: number;
  /** How many costly layouts it is mounted in; see `rehypeLayoutLimit`. */
  mountLayouts?: number;
}

export function buildRehypePlugins({
  highlightPlugin,
  extra = [],
  sourceLines = false,
  mountDepth,
  mountLayouts,
}: RehypePipelineOptions): RehypePlugins {
  // Sanitize runs early so raw HTML in the *document* is cleaned. Plugin rehype
  // plugins are appended after it: plugin code is trusted (the user installed
  // it), so its output is intentionally not re-sanitized.
  const plugins: RehypePlugins = [
    rehypeRaw,
    [rehypeSanitize, markdownSanitizeSchema],
    [rehypeLayoutLimit, { start: mountLayouts }],
  ];
  // After the sanitizer, which drops the unknown tags an MDX file nests; before
  // the slugs, which read a nested heading's text once per level; and again at
  // the end, over what the plugins made. A function each: unified runs one it
  // is given twice only once.
  const limitDepth = mountDepth === undefined ? null : rehypeDepthLimit({ start: mountDepth });
  if (limitDepth) plugins.push(() => limitDepth);
  plugins.push(rehypeSlug);
  if (highlightPlugin) plugins.push(highlightPlugin);
  if (sourceLines) plugins.push(rehypeSourceLines);
  plugins.push(...extra);
  if (limitDepth) plugins.push(() => limitDepth);
  return plugins;
}

/** The chain react-markdown assembles from the same lists, for callers that render no React. */
export function buildProcessor(remarkPlugins: RemarkPlugins, rehypePlugins: RehypePlugins) {
  return (
    unified()
      .use(remarkParse)
      .use(remarkPlugins as PluggableList)
      // Raw HTML must survive into the hast tree so rehype-raw can parse it and
      // rehype-sanitize can clean it, exactly as react-markdown does internally.
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypePlugins as PluggableList)
  );
}
