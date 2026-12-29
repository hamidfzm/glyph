import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { act, waitFor } from "@testing-library/react";
import { expect, vi } from "vitest";
import type { DirectoryChanged } from "@/hooks/useTabEvents";
import type { useTabs } from "@/hooks/useTabs";
import { pickFiles, pickFolder, pickNewWorkspace, pickSaveDocument } from "@/lib/pickers";
import { EMPTY_SNAPSHOT, type Relink, type VaultSnapshot } from "@/lib/vault";
import { COMPLETE_SCAN } from "@/lib/workspaceScan";
import { resetWorkspaceSessions } from "@/lib/workspaceSession";
import { deferred } from "@/test/deferred";

// Shared harness for the useTabs suites (useTabs.*.test.tsx). Each of those
// files mocks "@/lib/pickers" itself — vi.mock is per-module and hoisted — and
// calls resetTabsMocks in its beforeEach.

export type TabsHook = { current: ReturnType<typeof useTabs> };

export type Invoker = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

// `list_markdown_files` returns items plus a truncation status (#436).
export const fileScan = (files: string[]) => ({ files, status: COMPLETE_SCAN });

/** A vault snapshot holding `files` and nothing else derived. */
export const vaultSnapshot = (
  files: string[] = [],
  over: Partial<VaultSnapshot> = {},
): VaultSnapshot => ({
  ...EMPTY_SNAPSHOT,
  files,
  graph: { nodes: files.map((id) => ({ id, label: id, degree: 0, orphan: true })), edges: [] },
  ...over,
});

export function makeInvoker(overrides: Partial<Record<string, Invoker>> = {}): Invoker {
  return async (cmd, args) => {
    const fn = overrides[cmd];
    if (fn) return fn(cmd, args);
    switch (cmd) {
      case "take_pending_opens":
        // Nothing was launched at this window.
        return [];
      case "document_path":
        // Every path is its file's one spelling, unless a test says otherwise (`spelledAs`).
        return args?.path;
      case "read_file":
        return "FILE BODY";
      case "window_showing_file":
        // No other window holds the note, so the open proceeds here.
        return false;
      case "set_window_files":
      case "watch_file":
      case "unwatch_file":
      case "watch_directory":
      case "unwatch_directory":
      case "write_file":
        return undefined;
      case "read_directory":
        return [];
      case "list_markdown_files":
        return fileScan([]);
      case "vault_snapshot":
      case "vault_refresh":
        return vaultSnapshot();
      case "vault_forget":
        return undefined;
      case "vault_resolve":
        return [];
      case "vault_query":
        return { filters: [], text: String(args?.query ?? ""), paths: [] };
      case "workspace_resolve":
        // Default: a plain, non-nested folder that's always adoptable.
        return {
          selected: String(args?.selected ?? ""),
          isGitRepo: false,
          gitTopLevel: null,
          nestedUnder: null,
          glyphConflict: null,
        };
      case "workspace_get_last_file":
        return null;
      case "workspace_set_last_file":
        return undefined;
      default:
        return undefined;
    }
  };
}

/** A `document_path` that rewrites each key of `spellings` to its value, as a backend
 *  that sees two spellings of one file does. */
export function spelledAs(spellings: Record<string, string>): Invoker {
  return async (_cmd, args) => {
    const path = String(args?.path);
    return spellings[path] ?? path;
  };
}

/** Route `write_file` to `writeFile`, every other command to `overrides` or the defaults. */
export function mockWriteFile(
  writeFile: ReturnType<typeof vi.fn>,
  overrides: Partial<Record<string, Invoker>> = {},
): void {
  vi.mocked(invoke).mockImplementation(
    makeInvoker({ ...overrides, write_file: writeFile as unknown as Invoker }) as typeof invoke,
  );
}

/** Hold each of the first `count` writes open until released; later writes land at once. */
export function holdWrites(count: number, overrides: Partial<Record<string, Invoker>> = {}) {
  const started = Array.from({ length: count }, () => deferred());
  const release = Array.from({ length: count }, () => deferred());
  let writes = 0;
  const writeFile = vi.fn(async () => {
    const n = writes++;
    if (n >= count) return;
    started[n].resolve();
    await release[n].promise;
  });
  mockWriteFile(writeFile, overrides);
  return { writeFile, started, release };
}

/** What `rename_path` and `move_path` report; by default nothing links to the entry. */
export const relinked = (newPath: string, over: Partial<Relink> = {}): Relink => ({
  newPath,
  files: [],
  stranded: [],
  failed: null,
  ...over,
});

/** A `rename_path` or `move_path` that rewrites no links, so the rename waits on no save. */
export function renamesTo(newPath: string): Invoker {
  return async () => relinked(newPath);
}

/** A `delete_path` the Trash took. */
export async function trashed() {
  return { outcome: "gone" };
}

/** Whether `command` ran for real rather than as a dry run. */
export const applied = (command: string) =>
  vi
    .mocked(invoke)
    .mock.calls.some(
      ([cmd, args]) => cmd === command && (args as { dryRun?: boolean }).dryRun === false,
    );

/** What each `write_file` call carried, in order. */
export function writesOf(writeFile: ReturnType<typeof vi.fn>) {
  return writeFile.mock.calls.map((call) => call[1]);
}

export function defaultOptions(over: Partial<Parameters<typeof useTabs>[0]> = {}) {
  return {
    reopenLastFile: false,
    openTabs: [] as string[],
    activeTabPath: "",
    recentFiles: [],
    recentWorkspaces: [],
    autoReload: false,
    // Autosave on is the default, so close keeps flush-saving silently unless a
    // test opts into the Save / Don't Save / Cancel prompt (#563).
    autoSave: true,
    defaultEditorMode: "view" as const,
    onSettingsChange: vi.fn(),
    onWorkspaceNotice: vi.fn(),
    confirmUnsaved: vi.fn(async () => "cancel" as const),
    confirmRelink: vi.fn(async () => true),
    ...over,
  };
}

interface EventPayloads {
  "opens-pending": string;
  "file-changed": string;
  "directory-changed": DirectoryChanged;
}

export function captureListener<E extends keyof EventPayloads>(event: E) {
  type Handler = (e: { payload: EventPayloads[E] }) => void;
  const ref: { handler: Handler | null } = { handler: null };
  vi.mocked(listen).mockImplementation(((name: string, fn: Handler) => {
    if (name === event) ref.handler = fn;
    return Promise.resolve(() => {});
  }) as unknown as typeof listen);
  return ref;
}

/** Report a change to `path` and wait out the reload debounce; a parked read stays out. */
export async function changeOnDisk(
  fileChanged: ReturnType<typeof captureListener<"file-changed">>,
  path: string,
) {
  await act(async () => {
    fileChanged.handler?.({ payload: path });
    await new Promise((r) => setTimeout(r, 350));
  });
}

/** Settle a parked call and let whatever awaited it run to the end. */
export async function deliver(settle: () => void) {
  await act(async () => {
    settle();
    await new Promise((r) => setTimeout(r, 0));
  });
}

export function watchDirectoryCalls(path: string) {
  return vi
    .mocked(invoke)
    .mock.calls.filter(
      (c) => c[0] === "watch_directory" && (c[1] as { path: string }).path === path,
    );
}

/** Reset every Tauri and picker mock to the defaults the suites assume. */
export function resetTabsMocks(): void {
  resetWorkspaceSessions();
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(makeInvoker() as typeof invoke);
  vi.mocked(listen).mockReset();
  vi.mocked(listen).mockResolvedValue(() => {});
  vi.mocked(pickFolder).mockReset();
  vi.mocked(pickFiles).mockReset();
  vi.mocked(pickSaveDocument).mockReset();
  vi.mocked(pickNewWorkspace).mockReset();
}

/** Open /p/a.md in edit mode and return its tab id, ready for save tests. */
export async function openEditable(result: TabsHook) {
  await waitFor(() => expect(result.current.initializing).toBe(false));
  await act(async () => {
    await result.current.openFile("/p/a.md");
  });
  const tabId = result.current.tabs[0].id;
  act(() => {
    result.current.setTabMode(tabId, "edit");
  });
  return tabId;
}

/** Open the workspace /p/ws and its note a.md, in the default view mode, and return the tab id. */
export async function openWorkspaceNote(result: TabsHook) {
  await waitFor(() => expect(result.current.initializing).toBe(false));
  await act(async () => {
    await result.current.openFolder("/p/ws");
  });
  await act(async () => {
    await result.current.openFile("/p/ws/a.md");
  });
  return result.current.tabs[0].id;
}

export function fileOf(result: TabsHook, index = 0) {
  const tab = result.current.tabs[index];
  if (tab.kind !== "file") throw new Error("expected a file tab");
  return tab.file;
}
