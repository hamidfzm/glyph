import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { markdownMounts } from "@/lib/plugins/markdownMounts";
import { MarkdownMount } from "./MarkdownMount";

/** Draws what plugins mount through `ctx.markdown.mount`, in the elements they gave. */
export function MarkdownMounts() {
  const mounts = useRegistryEntries(markdownMounts);
  return mounts.map((mount) => <MarkdownMount key={mount.key} mount={mount} />);
}
