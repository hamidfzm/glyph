import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EntryEditingState } from "@/components/layout/FileTreeEntry";

/**
 * The tree row being named inline, and keyboard focus across the edit: the
 * input unmounts when it ends, and a rename then replaces the row. Focus that
 * leaves the tree meanwhile stays where it went.
 */
export function useFileTreeInlineEdit() {
  const treeRef = useRef<HTMLDivElement>(null);
  const hasFocusRef = useRef(false);
  const [editing, setEditing] = useState<EntryEditingState | null>(null);
  const [rowToFocus, setRowToFocus] = useState<{ path: string } | null>(null);

  const endEdit = useCallback((path: string) => {
    setEditing(null);
    setRowToFocus({ path });
  }, []);

  // Only the edit that ended last is followed to its new name.
  const followRename = useCallback((from: string, to: string) => {
    setRowToFocus((prev) => (prev?.path === from ? { path: to } : prev));
  }, []);

  const handleFocus = () => {
    hasFocusRef.current = true;
  };

  // A window that loses focus blurs the element but leaves it active.
  const handleBlur = () => {
    hasFocusRef.current = !!treeRef.current?.contains(document.activeElement);
  };

  // With the row removed and focus nowhere, no blur tells of a click on text.
  useEffect(() => {
    const handlePointerDown = () => {
      if (document.activeElement === document.body) hasFocusRef.current = false;
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, []);

  // React sends no blur for an element it removes, so the ref still holds when
  // the input or the old row took focus with it.
  useLayoutEffect(() => {
    const isFocusLost = hasFocusRef.current && document.activeElement === document.body;
    if (!rowToFocus || !isFocusLost) return;
    const selector = `[data-tree-path="${CSS.escape(rowToFocus.path)}"]`;
    treeRef.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [rowToFocus]);

  return {
    treeRef,
    editing,
    beginEdit: setEditing,
    endEdit,
    followRename,
    handleFocus,
    handleBlur,
  };
}
