import { useTabsContext } from "@/contexts/TabsContext";
import { useZoomApi } from "@/contexts/ZoomContext";
import { useAIController } from "@/hooks/useAIController";
import { useExport } from "@/hooks/useExport";
import { useExportNotice } from "@/hooks/useExportNotice";
import { useExportSite } from "@/hooks/useExportSite";
import { usePluginExporterRunner } from "@/hooks/usePluginExporterRunner";
import { usePrint } from "@/hooks/usePrint";
import { useReadAloudController } from "@/hooks/useReadAloudController";
import { useSettings } from "@/hooks/useSettings";
import { useShareLink } from "@/hooks/useShareLink";
import { aiDocContext } from "@/lib/aiPrompts";

/**
 * The document-surface controllers the shell owns: AI chat, read-aloud, print,
 * the export formats, workspace website export, the share link, the notice they share,
 * zoom, and the plugin exporter runner. Each is driven by the active document,
 * so they are built together.
 */
export function useShellControllers() {
  const { settings } = useSettings();
  const { activeFile, displayContent, workspace, workspaceFiles, readTocEntries } =
    useTabsContext();

  const aiController = useAIController(
    settings.ai,
    aiDocContext({
      path: activeFile?.path,
      content: displayContent,
      workspaceRoot: workspace?.root,
      workspaceFiles,
    }),
  );
  const readAloud = useReadAloudController(settings.ai, () => displayContent);
  const printDoc = usePrint({ readEntries: readTocEntries, settings: settings.print });
  const exportNotice = useExportNotice();
  const { showNotice, captureSeenNotice } = exportNotice;
  const exporters = useExport({
    readEntries: readTocEntries,
    settings: settings.print,
    filePath: activeFile?.path,
    content: displayContent,
    showNotice,
    captureSeenNotice,
  });
  const siteExporter = useExportSite({ root: workspace?.root, showNotice, captureSeenNotice });
  const copyShareLink = useShareLink({ file: activeFile, showNotice });
  // Zoom In/Out/Actual-Size dispatch to whichever document surface is active
  // (note font, a plugin tab's own zoom) via the ZoomProvider; no-op with nothing focused.
  const zoomActions = useZoomApi()?.actions;
  const runPluginExporter = usePluginExporterRunner({
    filePath: activeFile?.path,
    content: displayContent,
    showNotice,
    captureSeenNotice,
  });

  return {
    aiController,
    readAloud,
    tts: readAloud.tts,
    printDoc,
    exporters,
    siteExporter,
    copyShareLink,
    exportNotice,
    zoomActions,
    runPluginExporter,
  };
}

export type ShellControllers = ReturnType<typeof useShellControllers>;
