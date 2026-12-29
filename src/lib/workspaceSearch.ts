import { invoke } from "@tauri-apps/api/core";

// Mirrors the Rust `search_workspace` command in
// `src-tauri/src/commands/search.rs`.

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export interface SearchMatch {
  /** 1-based line number in the source file. */
  line: number;
  /** Byte offset within the line; `line:column` is a match's stable identity. */
  column: number;
  before: string;
  /** The matched fragment, rendered highlighted. */
  text: string;
  after: string;
}

export interface FileMatches {
  path: string;
  matches: SearchMatch[];
}

export interface SearchResults {
  files: FileMatches[];
  total: number;
  /** True when a cap cut the scan short and the query needs narrowing. */
  truncated: boolean;
  /** Files left unread because they are over the size cap. */
  oversized: number;
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  caseSensitive: false,
  wholeWord: false,
  regex: false,
};

export const EMPTY_SEARCH_RESULTS: SearchResults = {
  files: [],
  total: 0,
  truncated: false,
  oversized: 0,
};

export function searchWorkspace(
  path: string,
  query: string,
  options: SearchOptions,
): Promise<SearchResults> {
  return invoke<SearchResults>("search_workspace", { path, query, options });
}

const LEAD_CHARS = 18;

/** The end of `before`, cut at a word where there is one. A result row in the
 *  sidebar is some thirty characters wide and must not lose the match itself. */
export function shortLead(before: string): string {
  const chars = [...before.trimStart()];
  if (chars.length <= LEAD_CHARS) return chars.join("");
  const tail = chars.slice(-LEAD_CHARS).join("");
  return `…${tail.replace(/^\S*\s+(?=\S)/, "")}`;
}
