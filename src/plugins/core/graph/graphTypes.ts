import type { GraphEdge, GraphNode } from "@/lib/plugins/types";

/** Every indexed note and the resolved links between them, as the vault answers. */
export interface WorkspaceGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
