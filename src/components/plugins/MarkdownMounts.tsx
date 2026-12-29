import { useState } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useRegistryEntries } from "@/hooks/usePluginRegistry";
import { markdownMounts } from "@/lib/plugins/markdownMounts";
import { MarkdownMount } from "./MarkdownMount";

/**
 * Draws what plugins mount through `ctx.markdown.mount`, in the elements they
 * gave. A plugin that empties such an element itself makes React throw as it
 * removes the mount, which must not reach the app's own boundary and take the
 * window down. The boundary here catches it and draws the mounts that are left
 * again.
 */
export function MarkdownMounts() {
  const mounts = useRegistryEntries(markdownMounts);
  const [attempt, setAttempt] = useState(0);
  return (
    <ErrorBoundary key={attempt} fallback={null} onError={() => setAttempt((n) => n + 1)}>
      {mounts.map((mount) => (
        <MarkdownMount key={mount.key} mount={mount} />
      ))}
    </ErrorBoundary>
  );
}
