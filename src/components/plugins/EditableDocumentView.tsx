import { useDocumentViewMount } from "@/hooks/useDocumentViewMount";
import { EDITABLE_VIEW_ATTRIBUTE } from "@/lib/plugins/documentViews";
import type { DocumentViewEntry } from "@/lib/plugins/types";
import type { ViewedMode } from "@/lib/plugins/viewedDocument";

interface EditableDocumentViewProps {
  view: DocumentViewEntry;
  filePath: string;
  content: string;
  mode: ViewedMode;
  onCommit: (text: string) => boolean;
  onError: (view: DocumentViewEntry) => void;
}

/** A document drawn and edited by a plugin's view, which fills the pane and scrolls itself. */
export function EditableDocumentView(props: EditableDocumentViewProps) {
  const hostRef = useDocumentViewMount(props);
  return (
    <div
      ref={hostRef}
      className="markdown-host flex-1 relative min-h-0 min-w-0"
      {...{ [EDITABLE_VIEW_ATTRIBUTE]: "" }}
    />
  );
}
