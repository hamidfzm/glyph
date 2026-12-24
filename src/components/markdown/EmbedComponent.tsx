import { invoke } from "@tauri-apps/api/core";
import type { TFunction } from "i18next";
import { type ComponentPropsWithoutRef, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderIcon } from "@/components/icons/FolderIcon";
import { useEmbedContext } from "@/contexts/EmbedContext";
import { extractHeadingSection } from "@/lib/headingSection";
import { basename } from "@/lib/paths";
import { MarkdownContent } from "./MarkdownContent";

type LoadState = { status: "loading" } | { status: "error" } | { status: "ready"; content: string };

// Resolves a `![[note]]` embed placeholder (a `<div class="markdown-embed">`
// emitted by remarkWikilink) into inline content: it reads the target file,
// slices the requested heading section, and renders it through a nested
// MarkdownContent. Broken targets, cycles, and missing headings render a small
// placeholder instead. The recursion guard rides on EmbedContext.chain, which
// each nested MarkdownContent extends with its own file path, so passing the
// target as `filePath` is all that threads the chain to the next level.
export function EmbedComponent(props: ComponentPropsWithoutRef<"div">) {
  const { t } = useTranslation("common");
  const { workspaceFiles, onOpenWikilink, chain } = useEmbedContext();

  const attrs = props as Record<string, unknown>;
  const path = attrs["data-embed-path"] as string | undefined;
  const heading = attrs["data-embed-heading"] as string | undefined;
  const target = (attrs["data-embed-target"] as string | undefined) ?? "";
  const depth = attrs["data-embed-depth"] as number | undefined;
  const layouts = attrs["data-embed-layouts"] as number | undefined;
  // The index has not answered for this document yet, so the target is not
  // known to be missing; showing "not found" here would flash on every open.
  const pending = attrs["data-embed-pending"] !== undefined;

  // Only ever read a file the resolver already matched to a workspace member.
  // `data-embed-path` can be injected via raw HTML that survives the sanitizer,
  // so this gate (mirroring openFile's) stops `read_file` from touching an
  // arbitrary absolute path the moment the document renders.
  const inWorkspace = !!path && !!workspaceFiles?.includes(path);
  const isCircular = !!path && chain.includes(path);
  const canLoad = inWorkspace && !isCircular;

  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    if (!canLoad) return;
    let alive = true;
    setState({ status: "loading" });
    invoke<string>("read_file", { path })
      .then((content) => {
        if (alive) setState({ status: "ready", content });
      })
      .catch(() => {
        if (alive) setState({ status: "error" });
      });
    return () => {
      alive = false;
    };
  }, [canLoad, path]);

  if (pending) {
    return (
      <div className="markdown-embed">
        <p className="markdown-embed__status">{t("embed.loading")}</p>
      </div>
    );
  }
  if (!inWorkspace) {
    return (
      <div className="markdown-embed markdown-embed--broken">{t("embed.broken", { target })}</div>
    );
  }
  if (isCircular) {
    return (
      <div className="markdown-embed markdown-embed--broken">{t("embed.circular", { target })}</div>
    );
  }

  return (
    <div className="markdown-embed">
      {onOpenWikilink && (
        <button
          type="button"
          className="markdown-embed__source"
          title={t("embed.openSource")}
          aria-label={t("embed.openSource")}
          onClick={() => path && onOpenWikilink(path, heading)}
        >
          <FolderIcon />
        </button>
      )}
      <div className="markdown-embed__body">
        {renderBody(
          state,
          path as string,
          heading,
          depth,
          layouts,
          workspaceFiles,
          onOpenWikilink,
          t,
        )}
      </div>
    </div>
  );
}

function renderBody(
  state: LoadState,
  path: string,
  heading: string | undefined,
  depth: number | undefined,
  layouts: number | undefined,
  workspaceFiles: string[] | undefined,
  onOpenWikilink: ((path: string, heading?: string) => void) | undefined,
  t: TFunction<"common">,
) {
  if (state.status === "loading") {
    return <p className="markdown-embed__status">{t("embed.loading")}</p>;
  }
  if (state.status === "error") {
    return (
      <p className="markdown-embed__status markdown-embed--broken">
        {t("embed.error", { target: basename(path) })}
      </p>
    );
  }

  const content = heading ? extractHeadingSection(state.content, heading) : state.content;
  if (heading && content === "") {
    return (
      <p className="markdown-embed__status markdown-embed--broken">
        {t("embed.headingNotFound", { heading })}
      </p>
    );
  }

  // filePath=path both resolves the embed's own wikilinks and extends
  // EmbedContext.chain (via MarkdownContent's provider) for cycle detection.
  return (
    <MarkdownContent
      content={content}
      filePath={path}
      workspaceFiles={workspaceFiles}
      onOpenWikilink={onOpenWikilink}
      showFrontmatter={false}
      depth={depth}
      layouts={layouts}
    />
  );
}
