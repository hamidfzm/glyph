import { vi } from "vitest";
import type { WorkspaceSearchController } from "@/hooks/useWorkspaceSearch";
import {
  DEFAULT_SEARCH_OPTIONS,
  EMPTY_SEARCH_RESULTS,
  type SearchResults,
} from "@/lib/workspaceSearch";

/** A closed search with nothing found; a test names only what it is about. */
export function searchController(
  overrides: Partial<WorkspaceSearchController> = {},
): WorkspaceSearchController {
  return {
    open: false,
    query: "",
    options: DEFAULT_SEARCH_OPTIONS,
    results: EMPTY_SEARCH_RESULTS,
    searching: false,
    failed: false,
    locateFailed: false,
    focusWanted: false,
    onFocused: vi.fn(),
    setQuery: vi.fn(),
    toggleOption: vi.fn(),
    openPanel: vi.fn(),
    closePanel: vi.fn(),
    openMatch: vi.fn(),
    ...overrides,
  };
}

/** Two hits in one file of the workspace at `/ws`. */
export const TWO_HITS: SearchResults = {
  files: [
    {
      path: "/ws/notes/daily.md",
      matches: [
        { line: 4, column: 4, before: "the ", text: "needle", after: " is here" },
        { line: 9, column: 9, before: "a second ", text: "needle", after: "" },
      ],
    },
  ],
  total: 2,
  truncated: false,
  oversized: 0,
};
