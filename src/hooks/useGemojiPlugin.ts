import { useEffect, useState } from "react";
import type { Options } from "react-markdown";
import { hasEmojiShortcode, loadedGemoji, loadGemoji } from "@/components/markdown/lazyGemoji";

type RemarkPlugin = NonNullable<Options["remarkPlugins"]>[number];

/**
 * Lazily loads `remark-gemoji` the first time `content` contains an emoji
 * shortcode. Returns `null` until the plugin is ready or if none is present.
 */
export function useGemojiPlugin(content: string): RemarkPlugin | null {
  const contentHasShortcode = hasEmojiShortcode(content);
  // Loaded for another document already: a first render without it would give
  // the document's headings other ids than the outline has.
  const [plugin, setPlugin] = useState<RemarkPlugin | null>(() => loadedGemoji());

  useEffect(() => {
    if (!contentHasShortcode) return;
    loadGemoji().then((p) => setPlugin(() => p));
  }, [contentHasShortcode]);

  return contentHasShortcode ? plugin : null;
}
