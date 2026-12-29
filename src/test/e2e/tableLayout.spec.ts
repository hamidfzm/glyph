import { expect, type Page, test } from "@playwright/test";
import { buildAppCss } from "./appBundle";

// Where a cell's text lands takes an engine's layout, and the engines differ:
// WebKit swaps a cell's side paddings when the table runs right to left and the
// cell's text left to right.

let appCss: string;

test.beforeAll(async () => {
  appCss = await buildAppCss();
});

/** The left and right edges of each cell's text, row by row. */
async function textEdges(page: Page, dir: string, table: string) {
  await page.setContent(
    `<!doctype html><style>${appCss}</style><div class="markdown-body" dir="${dir}">` +
      `<div class="markdown-table-wrapper">${table}</div></div>`,
  );
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("tr"), (row) =>
      Array.from(row.cells, (cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const { left, right } = range.getBoundingClientRect();
        return { left, right };
      }),
    ),
  );
}

const LATIN = ["Name", "Value", "Last"];
const PERSIAN = ["نام", "مقدار", "آخر"];

for (const dir of ["ltr", "rtl"]) {
  for (const [script, words] of [
    ["Latin", LATIN],
    ["Persian", PERSIAN],
  ] as const) {
    for (const columns of [2, 3]) {
      test(`keeps ${columns} columns of ${script} apart in a ${dir} table`, async ({ page }) => {
        // Every pairing of alignments, so some neighbors face each other.
        const sides = ["left", "right"];
        const rows = sides.flatMap((one) =>
          sides.map(
            (other) =>
              `<tr>${words
                .slice(0, columns)
                .map((word, i) => `<td style="text-align: ${i % 2 ? other : one}">${word}</td>`)
                .join("")}</tr>`,
          ),
        );
        for (const row of await textEdges(page, dir, `<table>${rows.join("")}</table>`)) {
          const across = row.sort((a, b) => a.left - b.left);
          for (let i = 1; i < across.length; i++) {
            expect(across[i].left - across[i - 1].right).toBeGreaterThan(15);
          }
        }
      });
    }
  }
}

// The website export and the OS preview write a column's alignment as `align`.
test("aligns a column by its align attribute, and by nothing at the start", async ({ page }) => {
  const [head, body] = await textEdges(
    page,
    "ltr",
    `<table><tr><th>First</th><th align="right">A long heading</th></tr>` +
      `<tr><td>1</td><td align="right">42</td></tr></table>`,
  );
  expect(body[1].right).toBeCloseTo(head[1].right, 0);
  expect(body[1].left).toBeGreaterThan(head[1].left + 10);
  expect(body[0].left).toBeCloseTo(head[0].left, 0);
});
