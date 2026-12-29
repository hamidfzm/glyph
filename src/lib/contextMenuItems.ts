// Builds the items for the in-app (themed) right-click menu. Kept separate from
// the hook and the component so the menu's contents are pure, easy to unit test,
// and free of any React or OS-native menu API.

import { openUrl } from "@tauri-apps/plugin-opener";
import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { AI_ACTIONS } from "./aiPrompts";
import { documentBody } from "./documentBody";

export interface ContextMenuActions {
  ttsSpeak?: (text: string) => void;
  ttsStop?: () => void;
  ttsSpeaking?: boolean;
  ttsAvailable?: boolean;
  /** Run an AI quick action; `selection` present when text was selected,
   *  otherwise the action targets the whole document. */
  aiAction?: (action: string, selection?: string) => void;
  aiConfigured?: boolean;
  content?: string | null;
}

export interface ContextMenuActionItem {
  kind: "action";
  label: string;
  onSelect: () => void;
  /** Optional leading icon (used by the file-tree menu). */
  icon?: ReactNode;
  /** Render with destructive emphasis, e.g. a red "Delete". */
  danger?: boolean;
  /** Listed, and reachable from the keyboard, but it does nothing. */
  disabled?: boolean;
  /** Makes the item a check item, on or off. */
  checked?: boolean;
  /** The label is a name, not our words: it reads in its own direction. */
  isName?: boolean;
  /** Quiet text at the end of the row, such as the folder a workspace is in. */
  detail?: string;
  /** The item's shortcut as the platform writes it, "Ctrl+Shift+O". */
  shortcut?: string;
}

export interface ContextMenuSubmenuItem {
  kind: "submenu";
  label: string;
  items: ContextMenuItem[];
}

export type ContextMenuItem =
  ContextMenuActionItem | { kind: "separator" } | ContextMenuSubmenuItem;

const SELECTION_PREVIEW_MAX = 30;
// Link actions only apply to external web URLs. Internal targets (wikilinks
// render as href="#", heading anchors, relative workspace paths) have no
// meaningful "copy address" or "open in browser" semantics. Other schemes that
// are "external" for click-through (mailto: etc.) are deliberately excluded
// too: "Open in External Browser" would be a misleading label for them.
export function isExternalHttpUrl(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

/** Copy text (a captured selection, a link href) to the clipboard. The text is
 *  captured up front (not read live) so it survives focus moving to the menu. */
export function copySelection(text: string): void {
  // Best-effort: the clipboard write can reject when the window isn't focused
  // or permission is denied. There's no meaningful recovery for a copy gesture,
  // so the rejection is swallowed rather than surfaced to the user.
  void navigator.clipboard.writeText(text).catch(() => undefined);
}

/** Select the document when the click is inside it, otherwise only the clicked body. */
export function selectAllContent(target: Element): void {
  const doc = documentBody();
  const body = doc?.contains(target) ? doc : target.closest(".markdown-body");
  const selection = window.getSelection();
  // The clicked body can unmount before the item runs (a hover preview closing).
  if (!body?.isConnected || !selection) return;
  const range = document.createRange();
  range.selectNodeContents(body);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function searchGoogle(query: string): void {
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  window.open(url, "_blank");
}

function selectionPreview(selection: string): string {
  if (selection.length <= SELECTION_PREVIEW_MAX) return selection;
  return `${selection.slice(0, SELECTION_PREVIEW_MAX)}…`;
}

/** Join non-empty groups with a single separator between each. */
export function joinGroups(groups: ContextMenuItem[][]): ContextMenuItem[] {
  const result: ContextMenuItem[] = [];
  for (const group of groups) {
    if (group.length === 0) continue;
    if (result.length > 0) result.push({ kind: "separator" });
    result.push(...group);
  }
  return result;
}

export function buildContextMenuItems(
  actions: ContextMenuActions,
  selection: string,
  t: TFunction<"common">,
  target: Element,
  linkHref?: string,
): ContextMenuItem[] {
  const link: ContextMenuItem[] = [];
  if (linkHref && isExternalHttpUrl(linkHref)) {
    link.push(
      {
        kind: "action",
        label: t("contextMenu.copyLinkAddress"),
        onSelect: () => copySelection(linkHref),
      },
      {
        kind: "action",
        label: t("contextMenu.openInBrowser"),
        // Best-effort like copySelection: no meaningful recovery for the gesture.
        onSelect: () => void openUrl(linkHref).catch(() => undefined),
      },
    );
  }

  const text: ContextMenuItem[] = [];
  if (selection) {
    text.push({
      kind: "action",
      label: t("contextMenu.copy"),
      onSelect: () => copySelection(selection),
    });
  }
  text.push({
    kind: "action",
    label: t("contextMenu.selectAll"),
    onSelect: () => selectAllContent(target),
  });
  if (selection) {
    text.push({
      kind: "action",
      label: t("contextMenu.searchGoogle", { query: selectionPreview(selection) }),
      onSelect: () => searchGoogle(selection),
    });
  }

  const tts: ContextMenuItem[] = [];
  if (actions.ttsAvailable) {
    if (actions.ttsSpeaking) {
      tts.push({
        kind: "action",
        label: t("contextMenu.stopReading"),
        onSelect: () => actions.ttsStop?.(),
      });
    } else {
      const textToRead = selection || actions.content || "";
      if (textToRead) {
        tts.push({
          kind: "action",
          label: selection ? t("contextMenu.readSelection") : t("contextMenu.readAloud"),
          onSelect: () => actions.ttsSpeak?.(textToRead),
        });
      }
    }
  }

  const ai: ContextMenuItem[] = [];
  if (actions.aiConfigured && (selection || actions.content)) {
    ai.push({
      kind: "submenu",
      label: t("contextMenu.ai"),
      items: AI_ACTIONS.map((action) => ({
        kind: "action" as const,
        label: t(selection ? "contextMenu.aiOnSelection" : "contextMenu.aiOnDocument", {
          action: t(`contextMenu.aiVerb.${action}`),
        }),
        // The document itself rides along in the chat's system prompt, so only
        // an explicit selection is passed as the action's target text.
        onSelect: () => actions.aiAction?.(action, selection || undefined),
      })),
    });
  }

  return joinGroups([link, text, tts, ai]);
}
