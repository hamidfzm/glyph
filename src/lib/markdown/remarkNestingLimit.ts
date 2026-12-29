import type { Processor } from "unified";
import { MAX_DEPTH } from "./rehypeDepthLimit";

// The spans whose content the parser resolves again at every level.
const SPANS = new Set(["emphasis", "image", "strikethrough", "strong"]);

type Event = [kind: "enter" | "exit", token: { type: string }, ...unknown[]];

/** Runs each time a span closes, over the events inside it, so a runaway stops early. */
function refuseDeepSpans(events: Event[]): Event[] {
  let depth = 0;
  for (const [kind, { type }] of events) {
    if (!SPANS.has(type)) continue;
    depth += kind === "enter" ? 1 : -1;
    if (depth >= MAX_DEPTH) throw new Error(`Nested more than ${MAX_DEPTH} levels deep`);
  }
  return events;
}

/**
 * Refuse spans nested deeper than a document may be mounted, while they are
 * parsed. The parser copies and rescans the content of a span once per level
 * around it, so 20 KB of nested emphasis takes seconds and 50 KB minutes, all
 * before `rehypeDepthLimit` has a tree to refuse. Links cannot nest.
 */
export function remarkNestingLimit(this: Processor) {
  const data = this.data() as { micromarkExtensions?: unknown[] };
  data.micromarkExtensions ??= [];
  data.micromarkExtensions.push({ insideSpan: { null: [{ resolveAll: refuseDeepSpans }] } });
}
