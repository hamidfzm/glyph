// Message protocol between the host and a sandboxed plugin worker. The worker
// only ever talks to the host through these messages; it has no DOM, no Tauri
// invoke, and no network of its own: the frame around it carries its fetches
// to the declared `network:<host>` hosts (frame.ts).

import type { ExportDocument } from "@/lib/plugins/types";

/** Host -> worker. */
export type HostMessage =
  | {
      type: "init";
      source: string;
      apiVersion: string;
      settings: Record<string, unknown>;
    }
  | { type: "run-command"; id: string }
  | { type: "build-export"; callId: number; id: string; bodyHtml: string; doc: ExportDocument }
  /** Run a registered dictionary's `load()`; nothing is read until a language is selected. */
  | { type: "load-dictionary"; callId: number; language: string }
  /** Reply to any worker-initiated call (workspace-read/list, asset-read). */
  | { type: "host-result"; callId: number; ok: boolean; value?: unknown; error?: string };

/** Worker -> host. */
export type WorkerMessage =
  | { type: "activated" }
  | { type: "error"; message: string }
  | {
      type: "register-command";
      id: string;
      title: string;
      menu?: "file" | "view";
      shortcut?: string;
      when?: "workspace";
      icon?: string;
      actionBar?: boolean;
    }
  | { type: "add-styles"; css: string }
  | { type: "register-color-scheme"; id: string; label: string; css: string }
  | {
      type: "register-translations";
      locale: string;
      namespace: string;
      resources: Record<string, unknown>;
    }
  | { type: "notify"; message: string }
  | { type: "settings-set"; key: string; value: unknown }
  | { type: "register-exporter"; id: string; label: string; extension: string }
  | { type: "register-site-theme"; id: string; label: string; css: string }
  | { type: "register-file-type"; extensions: string[]; language: string }
  | {
      type: "export-result";
      callId: number;
      ok: boolean;
      output?: string | number[];
      error?: string;
    }
  | { type: "register-dictionary"; language: string; label: string; scripts?: string[] }
  | {
      type: "dictionary-result";
      callId: number;
      ok: boolean;
      sources?: { aff: string; dic: string };
      error?: string;
    }
  | { type: "workspace-read"; callId: number; path: string }
  | { type: "workspace-list"; callId: number }
  /** Read one of the plugin's own manifest-declared files; resolves to bytes. */
  | { type: "asset-read"; callId: number; path: string };

/** Worker -> the outer of its two frames, which makes the request (carryFetch.ts);
 * never seen by the host. */
export type FetchRequest = {
  type: "fetch";
  id: number;
  url: string;
  method: string;
  headers: [string, string][];
  body?: ArrayBuffer;
  integrity: string;
  cache: RequestCache;
};

/** Worker -> the outer frame: stop request `id`, or the reading of its body. */
export type FetchAbort = { type: "fetch-abort"; id: number };

/** Outer frame -> worker: the response to a FetchRequest. A body that is not a
 * stream is one the engine could not transfer as one. */
export type FetchResult =
  | {
      type: "fetch-result";
      id: number;
      ok: true;
      status: number;
      statusText: string;
      headers: [string, string][];
      url: string;
      body: ReadableStream<Uint8Array> | ArrayBuffer | null;
    }
  | { type: "fetch-result"; id: number; ok: false; error: string };
