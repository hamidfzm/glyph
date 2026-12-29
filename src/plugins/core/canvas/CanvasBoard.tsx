import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import type { I18nApi, ViewedDocument, WorkspaceApi } from "@/lib/plugins/types";
import { CanvasEditor } from "./CanvasEditor";
import { CanvasErrorBoundary } from "./CanvasErrorBoundary";
import { CanvasLostText } from "./CanvasLostText";
import { CanvasViewer } from "./CanvasViewer";
import { CanvasContext, type CanvasHost } from "./canvasContext";
import { addLostText, forgetLostTexts, loadLostTexts } from "./lostTextStore";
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
    (serialized: string, base: string) => {
      // The board is a render behind a file that just changed: an edit to it
      // would put the old content back.
      if (doc.getText() !== base || !doc.commit(serialized)) return false;
      redraw();
      return true;
    },
    [doc],
  );

  const [lostTexts, setLostTexts] = useState(() => loadLostTexts(doc.path));

  const host = useMemo<CanvasHost>(
    () => ({
      ...services,
      filePath: doc.path,
      workspaceRoot,
      onTextLost: (lost) => {
        addLostText(doc.path, lost);
        setLostTexts(loadLostTexts(doc.path));
      },
    }),
    [services, doc.path, workspaceRoot],
  );

  const handleDismiss = () => {
    forgetLostTexts(doc.path);
    setLostTexts([]);
  };

  const Board = mode === "view" ? CanvasViewer : CanvasEditor;
  return (
    <CanvasContext.Provider value={host}>
      <CanvasErrorBoundary key={mode} text={text}>
        <Board content={text} onChange={handleChange} viewportKey={doc.path} />
      </CanvasErrorBoundary>
      {lostTexts.length > 0 && (
        <CanvasLostText text={lostTexts.join("\n\n")} onDismiss={handleDismiss} />
      )}
    </CanvasContext.Provider>
  );
}
