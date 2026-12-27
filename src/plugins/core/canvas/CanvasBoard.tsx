import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import type { I18nApi, ViewedDocument, WorkspaceApi } from "@/lib/plugins/types";
import { CanvasEditor } from "./CanvasEditor";
import { CanvasErrorBoundary } from "./CanvasErrorBoundary";
import { CanvasLostText } from "./CanvasLostText";
import { CanvasViewer } from "./CanvasViewer";
import { CanvasContext, type CanvasHost } from "./canvasContext";
import { useLanguageVersion } from "./useLanguageVersion";

interface CanvasBoardProps {
  doc: ViewedDocument;
  services: Omit<CanvasHost, "filePath" | "workspaceRoot" | "onTextLost">;
  i18n: Pick<I18nApi, "onLanguageChange">;
  workspace: Pick<WorkspaceApi, "getRoot" | "onChange">;
  /** Called once the board is in the document. */
  onDrawn: () => void;
}

/** The open canvas: a board to read in view mode and to edit in edit mode. */
export function CanvasBoard({ doc, services, i18n, workspace, onDrawn }: CanvasBoardProps) {
  const text = useSyncExternalStore(doc.onChange, doc.getText);
  const mode = useSyncExternalStore(doc.onModeChange, doc.getMode);
  const workspaceRoot = useSyncExternalStore(workspace.onChange, workspace.getRoot);
  useLanguageVersion(i18n);
  useEffect(() => onDrawn(), [onDrawn]);

  // The document does not announce the view's own commits, so redraw after one.
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const handleChange = useCallback(
    (serialized: string) => {
      if (doc.commit(serialized)) redraw();
    },
    [doc],
  );

  const [lostText, setLostText] = useState<string | null>(null);

  const host = useMemo<CanvasHost>(
    () => ({ ...services, filePath: doc.path, workspaceRoot, onTextLost: setLostText }),
    [services, doc.path, workspaceRoot],
  );

  const Board = mode === "view" ? CanvasViewer : CanvasEditor;
  return (
    <CanvasContext.Provider value={host}>
      <CanvasErrorBoundary key={mode} text={text}>
        <Board content={text} onChange={handleChange} viewportKey={doc.path} />
      </CanvasErrorBoundary>
      {lostText && <CanvasLostText text={lostText} onDismiss={() => setLostText(null)} />}
    </CanvasContext.Provider>
  );
}
