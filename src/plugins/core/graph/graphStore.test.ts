import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred } from "@/test/deferred";
import { graphOf } from "@/test/fixtures/graph";
import { createGraphStore } from "./graphStore";
import type { WorkspaceGraph } from "./graphTypes";

const ROOT = "/workspace";
const OTHER_ROOT = "/elsewhere";
const graph = graphOf(
  ["/workspace/a.md", "/workspace/b.md"],
  [["/workspace/a.md", "/workspace/b.md"]],
);
const otherGraph = graphOf(["/workspace/a.md", "/workspace/b.md", "/workspace/c.md"]);

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A fake app with a workspace open; `fire` plays the app's change events. */
function setup() {
  const fire = { vaultChange: () => {}, workspaceChange: () => {} };
  const ctx = {
    vault: {
      graph: vi.fn<() => Promise<WorkspaceGraph>>(async () => graph),
      onChange: vi.fn((listener: () => void) => {
        fire.vaultChange = listener;
        return vi.fn();
      }),
    },
    workspace: {
      getRoot: vi.fn<() => string | null>(() => ROOT),
      onChange: vi.fn((listener: () => void) => {
        fire.workspaceChange = listener;
        return vi.fn();
      }),
    },
  };
  const startUnwatched = () =>
    createGraphStore(ctx as unknown as Parameters<typeof createGraphStore>[0]);
  /** The store with a graph tab in front: something subscribed. */
  const start = () => {
    const store = startUnwatched();
    store.subscribe(() => {});
    return store;
  };
  return { ctx, fire, start, startUnwatched };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createGraphStore", () => {
  it("asks the vault for the open workspace's graph", async () => {
    const { ctx, start } = setup();
    const store = start();

    expect(ctx.vault.graph).toHaveBeenCalledOnce();
    expect(store.get()).toEqual({ root: ROOT, graph: null });
    await flushMicrotasks();
    expect(store.get()).toEqual({ root: ROOT, graph });
  });

  it("asks the vault for nothing until something subscribes", async () => {
    const { ctx, fire, startUnwatched } = setup();
    const store = startUnwatched();
    fire.vaultChange();
    fire.workspaceChange();
    expect(ctx.vault.graph).not.toHaveBeenCalled();

    const listener = vi.fn();
    store.subscribe(listener);
    await flushMicrotasks();
    expect(ctx.vault.graph).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledOnce();
    expect(store.get()).toEqual({ root: ROOT, graph });
  });

  it("keeps its graph for the next subscriber, and asks again only after a change", async () => {
    const { ctx, fire, startUnwatched } = setup();
    const store = startUnwatched();
    const unsubscribe = store.subscribe(() => {});
    await flushMicrotasks();
    unsubscribe();

    store.subscribe(() => {})();
    expect(ctx.vault.graph).toHaveBeenCalledOnce();

    ctx.vault.graph.mockResolvedValue(otherGraph);
    fire.vaultChange();
    expect(ctx.vault.graph).toHaveBeenCalledOnce();
    store.subscribe(() => {});
    expect(store.get().graph).toBe(graph);
    await flushMicrotasks();
    expect(store.get().graph).toBe(otherGraph);
  });

  it("lets go of it for another workspace even while nothing is subscribed", async () => {
    const { ctx, fire, startUnwatched } = setup();
    const store = startUnwatched();
    store.subscribe(() => {})();
    await flushMicrotasks();

    ctx.workspace.getRoot.mockReturnValue(OTHER_ROOT);
    fire.workspaceChange();
    expect(store.get()).toEqual({ root: OTHER_ROOT, graph: null });
  });

  it("is empty without a workspace, asking the vault nothing", async () => {
    const { ctx, start } = setup();
    ctx.workspace.getRoot.mockReturnValue(null);
    const store = start();
    await flushMicrotasks();

    expect(store.get()).toEqual({ root: null, graph: { nodes: [], edges: [] } });
    expect(ctx.vault.graph).not.toHaveBeenCalled();
  });

  it("keeps the graph on screen while a re-query after an index change is in flight", async () => {
    const { ctx, fire, start } = setup();
    const store = start();
    await flushMicrotasks();

    const pending = deferred<WorkspaceGraph>();
    ctx.vault.graph.mockReturnValue(pending.promise);
    fire.vaultChange();
    expect(ctx.vault.graph).toHaveBeenCalledTimes(2);
    expect(store.get().graph).toBe(graph);

    pending.resolve(otherGraph);
    await flushMicrotasks();
    expect(store.get()).toEqual({ root: ROOT, graph: otherGraph });
  });

  it("lets go of the graph when another workspace opens, until its own arrives", async () => {
    const { ctx, fire, start } = setup();
    const store = start();
    await flushMicrotasks();

    const pending = deferred<WorkspaceGraph>();
    ctx.workspace.getRoot.mockReturnValue(OTHER_ROOT);
    ctx.vault.graph.mockReturnValue(pending.promise);
    fire.workspaceChange();
    expect(store.get()).toEqual({ root: OTHER_ROOT, graph: null });

    pending.resolve(otherGraph);
    await flushMicrotasks();
    expect(store.get()).toEqual({ root: OTHER_ROOT, graph: otherGraph });
  });

  it("hands every empty state the same graph object", async () => {
    const { ctx, fire, start } = setup();
    ctx.workspace.getRoot.mockReturnValue(null);
    const store = start();
    const empty = store.get().graph;

    ctx.workspace.getRoot.mockReturnValue(ROOT);
    ctx.vault.graph.mockReturnValue(deferred<WorkspaceGraph>().promise);
    fire.workspaceChange();
    expect(store.get().graph).toBeNull();

    ctx.workspace.getRoot.mockReturnValue(null);
    fire.workspaceChange();
    expect(store.get().graph).toBe(empty);
  });

  it("drops an answer that arrives after the workspace was closed", async () => {
    const { ctx, fire, start } = setup();
    const pending = deferred<WorkspaceGraph>();
    ctx.vault.graph.mockReturnValue(pending.promise);
    const store = start();

    ctx.workspace.getRoot.mockReturnValue(null);
    fire.workspaceChange();
    pending.resolve(graph);
    await flushMicrotasks();
    expect(store.get()).toEqual({ root: null, graph: { nodes: [], edges: [] } });
  });

  it("never lets a stale answer replace the newest one", async () => {
    const { ctx, fire, start } = setup();
    const first = deferred<WorkspaceGraph>();
    const second = deferred<WorkspaceGraph>();
    const third = deferred<WorkspaceGraph>();
    ctx.vault.graph
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const store = start();
    fire.vaultChange();
    fire.vaultChange();

    third.resolve(graph);
    await flushMicrotasks();
    expect(store.get().graph).toBe(graph);

    first.resolve(otherGraph);
    await flushMicrotasks();
    expect(store.get().graph).toBe(graph);

    second.resolve(otherGraph);
    await flushMicrotasks();
    expect(store.get().graph).toBe(graph);
  });

  it("logs a failed first query and shows nothing to graph", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ctx, start } = setup();
    const failure = new Error("index unavailable");
    ctx.vault.graph.mockRejectedValue(failure);
    const store = start();
    await flushMicrotasks();

    expect(error).toHaveBeenCalledWith(expect.stringContaining(ROOT), failure);
    expect(store.get()).toEqual({ root: ROOT, graph: { nodes: [], edges: [] } });
  });

  it("logs a failed re-query and keeps the graph it had", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ctx, fire, start } = setup();
    const store = start();
    await flushMicrotasks();

    const failure = new Error("index unavailable");
    ctx.vault.graph.mockRejectedValue(failure);
    fire.vaultChange();
    await flushMicrotasks();

    expect(error).toHaveBeenCalledWith(expect.stringContaining(ROOT), failure);
    expect(store.get()).toEqual({ root: ROOT, graph });
  });

  it("notifies subscribers until they unsubscribe", async () => {
    const { fire, startUnwatched } = setup();
    const store = startUnwatched();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    await flushMicrotasks();
    expect(listener).toHaveBeenCalledOnce();

    listener.mockClear();
    unsubscribe();
    fire.vaultChange();
    await flushMicrotasks();
    expect(listener).not.toHaveBeenCalled();
  });
});
