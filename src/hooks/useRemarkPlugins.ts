import { useMemo } from "react";
import { usePluginsOptional } from "@/contexts/PluginsContext";
import {
  buildRemarkPlugins,
  type RemarkPipelineOptions,
  type RemarkPlugins,
} from "@/lib/markdown/pipeline";
import { useGemojiPlugin } from "./useGemojiPlugin";
import { useRegistryEntries } from "./usePluginRegistry";
import { useSettings } from "./useSettings";

type WikilinkAnswers = Pick<RemarkPipelineOptions, "resolutions" | "resolutionsPending">;

/** The remark plugins `content` renders with, shared by the viewer and the outline. */
export function useRemarkPlugins(
  content: string,
  { resolutions, resolutionsPending }: WikilinkAnswers = {},
): RemarkPlugins {
  const { settings } = useSettings();
  const features = settings.markdown;
  // With emoji off, the gemoji table never loads.
  const gemojiPlugin = useGemojiPlugin(features.emoji ? content : "");
  // Plugin-contributed remark plugins, appended to the built-in pipeline.
  const plugins = usePluginsOptional();
  const extra = useRegistryEntries(plugins?.remarkPlugins ?? null);

  return useMemo(
    () => buildRemarkPlugins({ resolutions, resolutionsPending, features, gemojiPlugin, extra }),
    [resolutions, resolutionsPending, features, gemojiPlugin, extra],
  );
}
