import type { Disposer, GlyphPluginContext } from "@/lib/plugins/types";
import type { WorkspaceGraph } from "./graphTypes";

export interface GraphState {
  /** Workspace the graph belongs to; null while none is open. */
  root: string | null;
  graph: WorkspaceGraph;
}

export interface GraphStore {
  get(): GraphState;
  subscribe(listener: () => void): Disposer;
}

// One object for every empty answer: the view lays the graph out again
// whenever its reference changes.
const EMPTY_GRAPH: WorkspaceGraph = { nodes: [], edges: [] };

/**
 * The open workspace's graph, kept current as the index or the workspace
 * changes. It outlives the graph tab, so a reopened tab draws at once.
 */
export function createGraphStore(ctx: Pick<GlyphPluginContext, "vault" | "workspace">): GraphStore {
  let state: GraphState = { root: null, graph: EMPTY_GRAPH };
  let latest = 0;
  const listeners = new Set<() => void>();

  const set = (next: GraphState) => {
    state = next;
    for (const listener of [...listeners]) listener();
  };

  const refresh = () => {
    const request = ++latest;
    const root = ctx.workspace.getRoot();
    // Another workspace: empty for one round trip rather than the last one's
    // notes under the new root. The same workspace keeps its graph until the
    // fresh one lands.
    if (root !== state.root) set({ root, graph: EMPTY_GRAPH });
    if (!root) return;
    ctx.vault.graph().then(
      (graph) => {
        if (request === latest) set({ root, graph });
      },
      (err) => console.error(`Failed to read the graph of ${root}:`, err),
    );
  };

  ctx.vault.onChange(refresh);
  ctx.workspace.onChange(refresh);
  refresh();

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
