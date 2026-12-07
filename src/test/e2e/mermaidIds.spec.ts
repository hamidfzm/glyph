import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// An exported HTML page holds each diagram's light and dark SVG, and Mermaid's
// styles, markers and gradients are addressed by id, so two that share one break
// each other. Mermaid makes those ids itself, and it needs the layout engine
// Vitest lacks, so the bundled version is checked here.

const MERMAID = fileURLToPath(
  new URL("../../../node_modules/mermaid/dist/mermaid.min.js", import.meta.url),
);

const SOURCES = {
  flowchart: "flowchart TD\n A[One] -->|label| B{Two}\n subgraph S\n B --> C[(Three)]\n end",
  sequence: "sequenceDiagram\n actor U\n participant A\n U->>A: call\n A-->>U: reply\n A-xU: lost",
  class: "classDiagram\n A <|-- B\n C *-- D\n A : +int x",
  state: "stateDiagram-v2\n [*] --> S\n S --> [*]",
  er: "erDiagram\n A ||--o{ B : has",
  gantt: "gantt\n dateFormat YYYY-MM-DD\n section s\n t1 :a1, 2024-01-01, 3d",
  journey: "journey\n section S\n Make tea: 5: Me",
  c4: 'C4Context\n Person(a, "A")\n System(b, "B")\n Rel(a, b, "uses")',
  sankey: "sankey-beta\nA,B,10\nB,C,5",
  mindmap: "mindmap\n root((r))\n  a\n  b",
  timeline: "timeline\n 2002 : L",
  block: "block-beta\n a b\n a --> b",
  architecture: "architecture-beta\n service d(database)[DB]\n service s(server)[S]\n d:L -- R:s",
  requirement:
    "requirementDiagram\n requirement r {\n id: 1\n text: t\n }\n element e {\n type: s\n }\n e - satisfies -> r",
  kanban: "kanban\n  Todo\n    [Create]",
  treemap: 'treemap-beta\n"A"\n  "B": 10',
};

interface MermaidGlobal {
  initialize(config: Record<string, unknown>): void;
  render(id: string, source: string): Promise<{ svg: string }>;
}

test("Mermaid's light and dark render of a diagram share no id", async ({ page }) => {
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({ path: MERMAID });

  const ids = await page.evaluate(async (sources) => {
    const { mermaid } = window as unknown as { mermaid: MermaidGlobal };
    const renderedIds = async (id: string, theme: string, source: string) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme });
      const container = document.createElement("div");
      container.innerHTML = (await mermaid.render(id, source)).svg;
      return Array.from(container.querySelectorAll("[id]"), (el) => el.id);
    };
    const found: Record<string, { light: string[]; dark: string[] }> = {};
    for (const [type, source] of Object.entries(sources)) {
      found[type] = {
        light: await renderedIds(`${type}-light`, "default", source),
        dark: await renderedIds(`${type}-dark`, "dark", source),
      };
    }
    return found;
  }, SOURCES);

  for (const [type, { light, dark }] of Object.entries(ids)) {
    expect(light, type).toContain(`${type}-light`);
    expect(dark, type).toContain(`${type}-dark`);
    expect(
      light.filter((id) => dark.includes(id)),
      type,
    ).toEqual([]);
  }
});
