---
title: Glyph Sample Document
author: Glyph Team
date: 2026-04-15
tags: [markdown, demo, sample]
status: published
---

# Glyph Feature Showcase

This document demonstrates all the rendering features supported by Glyph. The YAML frontmatter at the top is rendered as the metadata block you see above this paragraph — `title`, `author`, `date`, and `tags` are recognised; other string keys appear in a small key/value list.

## Contents

- [Frontmatter](#frontmatter)
- [GitHub Flavored Markdown](#github-flavored-markdown)
- [Code Blocks](#code-blocks)
- [Math / LaTeX](#math--latex)
- [Mermaid Diagrams](#mermaid-diagrams)
- [D2 Diagrams](#d2-diagrams)
- [Maps](#maps)
- [CSV / TSV Tables](#csv--tsv-tables)
- [Footnotes](#footnotes)
- [Emoji Shortcodes](#emoji-shortcodes)
- [Bidirectional Text](#bidirectional-text)
- [Blockquotes](#blockquotes)
- [Raw HTML](#raw-html)
- [Images](#images)
- [Video and Audio](#video-and-audio)
- [Links](#links)
- [Jupyter Notebooks](#jupyter-notebooks)
- [Canvas](#canvas)
- [AI Assistant](#ai-assistant)
- [Keyboard Shortcuts](#keyboard-shortcuts)

## Frontmatter

Glyph reads YAML frontmatter at the top of a document and renders it as a heading block. Recognised keys:

| Key | Renders as |
|---|---|
| `title` | Large gradient heading at the top |
| `author` | Subtle line under the title with a person icon |
| `date` | Same line as `author`, with a calendar icon (shown verbatim — no reformatting) |
| `tags` | Chip-style pills, each in a deterministic colour derived from the tag name |
| anything else | Small uppercase key / value list at the bottom of the block |

Documents without frontmatter render as before — no extra spacing, no empty card.

With a folder open, these keys are also indexed workspace-wide: tags (frontmatter or inline `#tag`) fill the sidebar's Tags panel, and the command palette takes `tag:demo` or any frontmatter field as a filter (`status:draft`). See [[Index]] for a walkthrough.

The Tags panel is a core plugin: switch it off under **Settings → Plugins → Core plugins** and it leaves the sidebar, without loading its code. The `tag:` filter in the command palette stays.

## GitHub Flavored Markdown

### Tables

| Feature | Status | Priority |
|---------|--------|----------|
| GFM tables | Done | High |
| Task lists | Done | High |
| Footnotes | Done | Medium |
| Strikethrough | Done | Medium |

Hover a table and click the **expand button** in its top corner (always shown on touch screens) to open it full-screen in the lightbox: the header row stays in view while you scroll, zoom reflows the table instead of blurring it, and the text stays selectable.

### Task Lists

- [x] GitHub Flavored Markdown
- [x] Syntax highlighting with copy button
- [x] Math/LaTeX rendering
- [x] Mermaid diagrams
- [x] D2 diagrams
- [x] GeoJSON and TopoJSON maps
- [x] Tabs and in-document search
- [ ] Presentation mode

### Strikethrough & Autolinks

This text has ~~strikethrough~~ formatting. Visit https://github.com/hamidfzm/glyph for more info.

## Code Blocks

Hover over a code block to see the **copy button** in the top-right corner.

```typescript
function fibonacci(n: number): number {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

console.log(fibonacci(10)); // 55
```

```python
def quicksort(arr):
    if len(arr) <= 1:
        return arr
    pivot = arr[len(arr) // 2]
    left = [x for x in arr if x < pivot]
    middle = [x for x in arr if x == pivot]
    right = [x for x in arr if x > pivot]
    return quicksort(left) + middle + quicksort(right)
```

```rust
fn main() {
    let greeting = "Hello, Glyph!";
    println!("{greeting}");
}
```

## Math / LaTeX

Inline math: Einstein's famous equation $E = mc^2$ changed physics forever.

Block equations:

$$
\int_{-\infty}^{\infty} e^{-x^2} dx = \sqrt{\pi}
$$

$$
e^{i\pi} + 1 = 0
$$

Matrix notation:

$$\begin{pmatrix} a & b \\ c & d \end{pmatrix} \begin{pmatrix} x \\ y \end{pmatrix} = \begin{pmatrix} ax + by \\ cx + dy \end{pmatrix}$$

Math rendering is a core plugin: switch it off under **Settings → Plugins → Core plugins** and `$...$` and `$$...$$` show as plain text, without loading KaTeX.

## Mermaid Diagrams

```mermaid
graph TD
    A[Open File] --> B{File Type?}
    B -->|Markdown| C[Render Content]
    B -->|Other| D[Show Error]
    C --> E[Display in Viewer]
    E --> F[Watch for Changes]
    F -->|File Modified| C
```

```mermaid
sequenceDiagram
    participant U as User
    participant G as Glyph
    participant FS as File System
    U->>G: Open file.md
    G->>FS: Read file
    FS-->>G: File content
    G->>G: Render markdown
    G-->>U: Display rendered view
    FS->>G: File changed event
    G->>FS: Re-read file
    G-->>U: Update view
```

### `.mmd` source files

`.mmd` is recognised as either a raw Mermaid diagram source or a
MultiMarkdown document. Glyph sniffs the first non-comment line: if it
starts with a Mermaid declaration (`flowchart`, `graph`, `sequenceDiagram`,
`pie`, `mindmap`, `gantt`, etc.), the file is wrapped in a
` ```mermaid ` fence and rendered as a diagram. Anything else is treated
as plain markdown.

Open [[Flowchart]] for the diagram variant and [[Notes/Cooking]] for the
MultiMarkdown variant; both files use the `.mmd` extension.

Mermaid rendering is a core plugin: switch it off under **Settings → Plugins → Core plugins** and ` ```mermaid ` blocks and diagram `.mmd` files show their source instead, without loading the Mermaid engine.

## D2 Diagrams

Fenced code blocks tagged `d2` render as [D2](https://d2lang.com) diagrams,
theme-aware like Mermaid. D2 is well suited to architecture diagrams with
nested containers and labelled connections. Click any rendered diagram (D2 or
Mermaid) to open it in the lightbox, where you can zoom in and drag to move
around the detail.

```d2
direction: right

reader: Reader
glyph: Glyph {
  parse: Parse Markdown
  render: Render View
  parse -> render
}
reader -> glyph.parse: opens a file
glyph.render -> reader: rendered output
```

### `.d2` source files

A `.d2` file's whole body is diagram source. Glyph wraps it in a ` ```d2 `
fence and renders it directly, the same way `.mmd` files render as Mermaid.
`.d2` files show up in the workspace file tree and open straight into the
diagram viewer.

D2 rendering is a core plugin: switch it off under **Settings → Plugins → Core
plugins** and ` ```d2 ` blocks and `.d2` files show their source instead,
without loading the D2 engine.

Open [[Architecture]] for a full example using nested containers, a person
and cylinder shape, and bidirectional connections.

## Maps

Fenced code blocks tagged `geojson` or `topojson` render as maps you can drag
around and zoom with the buttons, a double-click, or the keyboard:

```geojson
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": { "name": "Ride around the lake" },
      "geometry": {
        "type": "LineString",
        "coordinates": [[6.14, 46.2], [6.24, 46.38], [6.63, 46.51], [6.91, 46.43], [6.86, 46.39], [6.59, 46.4], [6.33, 46.35], [6.14, 46.2]]
      }
    },
    { "type": "Feature", "properties": { "name": "Geneva" }, "geometry": { "type": "Point", "coordinates": [6.14, 46.2] } },
    { "type": "Feature", "properties": { "name": "Lausanne" }, "geometry": { "type": "Point", "coordinates": [6.63, 46.51] } }
  ]
}
```

TopoJSON stores each shared border once, so neighbours stay neighbours:

```topojson
{
  "type": "Topology",
  "objects": {
    "regions": {
      "type": "GeometryCollection",
      "geometries": [
        { "type": "Polygon", "arcs": [[0, 1]] },
        { "type": "Polygon", "arcs": [[2, -1]] }
      ]
    }
  },
  "arcs": [
    [[8, 50], [8.4, 49.5], [8, 49]],
    [[8, 49], [7, 49], [7, 50], [8, 50]],
    [[8, 50], [9.5, 50], [9.5, 49], [8, 49]]
  ]
}
```

Maps draw offline: no background map, and no network request. To see streets
and places behind the shapes, turn on the OpenStreetMap background under
**Settings → Plugins → Core plugins → Maps**. Glyph then loads map images from
openstreetmap.org for the area a map shows, once you reach that map. Exports and print always draw the
shapes alone, except Word documents, which leave maps out as they do diagrams.

Only the shapes are drawn: properties such as the names above are not shown.
Invalid data falls back to the raw code block, and so does a map of more than
100,000 points or 10,000 shapes. Maps are a core plugin: switch it off and
both kinds of block show their source, without loading the map code.

## CSV / TSV Tables

Fenced code blocks tagged `csv` or `tsv` render as styled, scrollable
tables instead of raw text. The first row is treated as the header.
Quoted fields with embedded commas, quotes, and newlines are supported.

```csv
Name,Role,Commits
Alice,Maintainer,1240
Bob,Contributor,87
"Carol, Jr.",Reviewer,312
```

Tab-separated values work the same way with a `tsv` fence:

```tsv
Symbol	Price	Change
AAPL	189.50	+1.2%
GLPH	42.00	-0.4%
```

Malformed data falls back gracefully to the raw code block.

## Footnotes

Glyph supports GitHub-style footnotes[^1]. You can reference them multiple times[^2].

Footnotes can contain **rich text** and even code[^3].

[^1]: This is a simple footnote rendered at the bottom of the document.
[^2]: Footnotes include back-references so you can navigate back.
[^3]: This footnote contains a code example: `console.log("Hello from a footnote!")`.

## Emoji Shortcodes

Glyph converts GitHub-style emoji shortcodes to Unicode:

:wave: Hello! :rocket: Ship it! :tada: Celebration! :bug: Found a bug :white_check_mark: Tests passing :heart: Love it :thumbsup: Approved

## Bidirectional Text

Each paragraph resolves its own direction from its first strong character, so RTL and LTR text mix freely in one document.

این بند به فارسی نوشته شده و از راست به چپ نمایش داده می‌شود، حتی وقتی بقیه سند انگلیسی است.

هذه الفقرة مكتوبة بالعربية وتعرض من اليمين إلى اليسار.

Mixed inline text works too: the word سلام means "hello" in Persian, and code like `let x = 1` stays left-to-right even inside an RTL paragraph.

- فهرست‌ها هم پشتیبانی می‌شوند
- Bullet items keep their own direction per line

> نقل‌قول‌ها نیز جهت خود را از متن می‌گیرند.

## Blockquotes

> "The best way to predict the future is to invent it."
> — Alan Kay

## GitHub Alerts

> [!NOTE]
> Useful information that users should know, even when skimming content.

> [!TIP]
> Helpful advice for doing things better or more easily.

> [!IMPORTANT]
> Key information users need to know to achieve their goal.

> [!WARNING]
> Urgent info that needs immediate user attention to avoid problems.

> [!CAUTION]
> Advises about risks or negative outcomes of certain actions.

## Raw HTML

Glyph allows a curated subset of inline HTML — the elements GitHub renders inside READMEs.

Subscript: H<sub>2</sub>O. Superscript: E = mc<sup>2</sup>.

Press <kbd>Cmd</kbd>+<kbd>K</kbd> to open the command palette.

<details>
<summary>Click to expand</summary>

Hidden content lives inside `<details>` blocks. Useful for FAQs, troubleshooting steps, and changelog entries.

</details>

<p align="center">Centered paragraphs work too.</p>

## Images

### Remote Images

![Mountain landscape](https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800&h=400&fit=crop)

![Forest path](https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=800&h=400&fit=crop)

### Local Images

Relative paths resolve against this file's folder, so SVGs and other images committed next to your notes render inline:

![Glyph turns Markdown into styled documents](./diagram.svg)

Click any image to open it in the lightbox: zoom in/out, fit or actual size, drag to pan around a zoomed-in image, and use the arrow keys to move between them. Press `Esc` or click the backdrop to close.

The workspace also ships standalone image files in several formats. Open `diagram.png`, `diagram.jpg`, `diagram.gif`, or `diagram.svg` from the file tree: each opens in the image viewer, where the same controls (zoom in/out, fit, actual size, scroll or drag to pan) apply, plus `Cmd/Ctrl+=/-/0` or `Cmd/Ctrl`+scroll to zoom. SVGs render crisply at any zoom.

### Inline SVG

You can also embed SVG straight into the markdown. It renders inline from a sanitised allowlist (shapes, gradients, and text — no scripts or external references), which is handy for small, theme-friendly diagrams:

<svg viewBox="0 0 320 120" width="320" height="120" role="img" aria-label="Inline SVG gradient badge">
  <defs>
    <linearGradient id="demo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6366f1" />
      <stop offset="1" stop-color="#0ea5e9" />
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="312" height="112" rx="16" fill="url(#demo)" />
  <circle cx="64" cy="60" r="34" fill="#ffffff" fill-opacity="0.18" />
  <path d="M50 60 l10 10 l20 -24" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
  <text x="190" y="68" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="700" fill="#ffffff">Inline SVG</text>
</svg>

Inline SVG can also embed raster or vector icons through `<image>`. A workspace-relative `href` resolves against this file's folder (through the asset protocol), and `http(s)` URLs load directly; every other scheme is dropped by the sanitiser.

<svg viewBox="0 0 160 80" width="160" height="80" role="img" aria-label="Inline SVG with embedded image icons">
  <image href="./diagram.svg" x="0" y="0" width="72" height="72" preserveAspectRatio="xMidYMid meet" />
  <image href="https://raw.githubusercontent.com/hamidfzm/glyph/main/src-tauri/icons/128x128.png" x="88" y="8" width="56" height="56" preserveAspectRatio="xMidYMid meet" />
</svg>

## Video and Audio

Media plays inline through raw HTML. Relative paths resolve against this file's
folder, the same way images do, and stay inside the opened workspace. On Linux
only remote media plays: local video and audio files are blocked for security.

<video src="./assets/demo.mp4" poster="./assets/demo-poster.png" width="320"></video>

<audio src="./assets/tone.mp3"></audio>

Controls are always shown and nothing is downloaded or decoded until you press
play, so opening a note never starts playback on its own. `<source>` children
work too, which is how you offer the same clip in more than one format:

<video width="320">
  <source src="./assets/demo.mp4" type="video/mp4" />
</video>

Exports differ by format, because only some can carry the bytes. The website
export copies media into the output tree and keeps the player. EPUB packages
files below the size limit in Settings > Print (turn it off, or raise it to 50
or 100 MB). HTML, DOCX, and PDF show the poster frame and name the file, so the
document stays a single file; an over-limit EPUB does the same. Printing does
too: a player with a poster prints its frame, one without is dropped rather
than printed as an empty box, and either way the file is named.

## Links

- [Glyph on GitHub](https://github.com/hamidfzm/glyph) — External links open in your system browser
- [Go to Code Blocks](#code-blocks) — Anchor links navigate within the document

### Wikilinks

When you open a folder as a workspace, `[[note]]` style links resolve to other markdown files inside it. Open the `samples/` folder (`Cmd/Ctrl+Shift+O`) to make these resolve:

- [[Index]] — links to `Index.md` in this workspace
- [[Notes/Cooking|kitchen notes]] — display custom text, link to `Notes/Cooking.md`
- [[Index#setup]] — link to a heading inside another note
- [[Missing]] — broken link, renders muted (no target in workspace)
- [[Cooking]]

Opening this file on its own (no folder) treats every wikilink as broken.

On desktop, resting the pointer on any of them pops up a preview of the target
without leaving this page: `[[Index#setup]]` previews just that section, and
`[[Missing]]` offers to create the note instead. Click the preview to open the
note for real, or move away (or press `Esc`) to dismiss it.

### Note embeds

Prefix a wikilink with `!` to render its target inline instead of linking to
it. With the `samples/` folder open, these expand in place:

![[Notes/Ingredients]]

![[Index#Setup]]

Each embed sits in a bordered block; hover it for a control that opens the
source note. `![[note#heading]]` embeds only that section. A missing target or
heading shows a placeholder, and a note that embeds itself (directly or through
a chain) shows a circular-embed placeholder instead of looping.

### Relative links

Standard markdown links with relative paths resolve against this document's
folder and open in the workspace, including paths that walk up with `../`. With
the `samples/` folder open, these all open in-app:

- [the index](./Index.md) — a sibling markdown file
- [kitchen notes](Notes/Cooking.md) — a file in a subfolder
- [the canvas demo](./canvas-demo.canvas) — opens as a canvas board

Relative image paths resolve the same way. This SVG sits in a sibling folder:

![A relative image from a sibling folder](./assets/relative-image.svg)

`../` and `../../` are best seen from a nested note, where they have somewhere
to climb to:

- [Notes/Relative-Links](Notes/Relative-Links.md) — one level deep; uses `../` to reach the root
- [Notes/Deep/Deeper-Relative-Links](Notes/Deep/Deeper-Relative-Links.md) — two levels deep; uses `../../`

Targets that resolve **outside** the open folder are refused. From this root
README, `../` already points above `samples/`, so links like
`[escape](../outside.md)` and images like `![](../outside.svg)` are not
followed and render nothing. Opening any of these files on its own (no folder)
leaves every relative link to the browser instead.

### Backlinks

When you have the `samples/` folder open, the **Backlinks** section under the file tree lists every other note that links to the current document. This file is referenced from [[Index]] and [[Notes/Cooking]], so opening either of them will show *this* file in their backlinks panel. Clicking a backlink opens the note at the line the link is on.

Backlinks is a core plugin: switch it off under **Settings → Plugins → Core plugins** and the section leaves the sidebar, without loading its code.

Renaming or moving a note or folder in the file tree keeps those links working: Glyph lists the notes whose `[[wikilinks]]`, `![[embeds]]`, relative `[links](Notes/Cooking.md)` and canvas cards point at it, and rewrites them once you confirm. Aliases and `#heading` fragments are kept, links inside inline code or fenced code blocks stay as written, and a same-named note in another folder keeps its own links. Wikilinks only reach the notes and canvases the workspace indexes, which leaves out hidden folders, so after renaming a note to another file type (a `.d2` diagram, say) or a folder to a hidden name, the wikilinks to it stay as written, while relative links and canvas cards still follow it. Those wikilinks, and any other link no rewrite can keep working (one to a name with `#` in it, or a wikilink to a note at the top of the workspace when a note of the same name sits beside the link), are listed apart before you confirm, so you can back out.

### Graph view

With the `samples/` folder open, press `Cmd/Ctrl+G` (or View → Open Graph) to see this workspace as a graph: every note is a node, every wikilink an edge. Hover a node to highlight its neighbours, click one to focus it and pull the view in around it, click the focused node again to open that note, drag to pan, and scroll to zoom. `Missing` targets never appear (broken links are dropped), and notes nothing links to render muted.

This workspace is wired to make the graph worth a look: [[Index]] and [[Graph View]] act as hubs, the cooking notes ([[Notes/Cooking]], [[Ingredients]], [[Techniques]]) form a tight cluster, and `Scratchpad` sits off on its own as a muted orphan. The [[Graph View]] note is a full walkthrough of the feature.

The graph is a core plugin: switch it off under **Settings → Plugins → Core plugins** and its tab, menu item, shortcut, and button leave with it, without loading its code.

### Daily notes

With the `samples/` folder open, press `Cmd/Ctrl+Shift+T` (or File → Open Today's Note) to open today's note, creating it first when it does not exist yet. By default it lands in `daily/` as `YYYY-MM-DD.md`, so the notes sort by date. File → Workspace Settings… → Daily Notes changes the folder, the file name pattern (`YYYY`, `YY`, `MM`, `M`, `DD`, and `D` are filled from today's date; text in `[brackets]` is kept as written), and an optional template file that every new note starts as a copy of. The settings are saved to `.glyph/config.json`, so they travel with the workspace.

### Export as a website

With the `samples/` folder open, `File → Export → Website…` turns this whole workspace into a static site: every note becomes a linked HTML page (the root `index.md`, or else this README, becomes `index.html`), wikilinks and relative links navigate between pages, images are copied alongside, Mermaid and D2 diagrams and maps render as inline SVG (while their core plugins are on), and a navigation sidebar ties it together. This folder's [`.glyph/site.json`](.glyph/site.json) shows the optional site metadata (editable in-app via File > Workspace Settings…): a site title for every page's browser tab and social tags, a shared description, a robots.txt directive, and a theme (GitHub-style by default, with a site header on every page; plugins can add more); a `favicon`, `socialImage`, and `baseUrl` can join it for link previews. The same export runs headless from the terminal for CI publishing:

```bash
glyph export samples/ --format site --out ./site
```

Exporting into the same folder twice keeps it in step with the workspace: a page whose note was deleted or renamed is removed, so the old URL stops resolving (after a rename that only changes the case of a name too, wherever the file system keeps the two names as two files). Only the previous export's own files are pruned, tracked in a `.glyph/site-manifest.json` the export writes into the output folder, so anything else you keep there (a `CNAME`, a `.nojekyll`) survives. Keep that manifest with the published site: delete or ignore it and the next export starts fresh and prunes nothing. If that cleanup cannot finish (another program holds an outdated page open, its folder cannot be written to, or the manifest cannot be read or written, say), the export still completes and says why outdated pages may be left behind: in a notice in the app, and as a `Warning:` line on stderr from the terminal. A page that could not be removed is tried again by the next export, and a manifest that does not parse is left as it is rather than replaced: repair it, or delete it to start fresh.

An image, media file or linked file that cannot be copied does not stop the export either. The pages are still written, and the export names what was not copied: in the same notice in the app, and as a `Warning:` line of its own on stderr from the terminal. When the file is still in the workspace and only the copy failed (another program holds the copy in the output folder open, say), the copy a previous export made of it is kept rather than pruned. When a note points at a file that is no longer there, the old copy is removed like any other outdated file, so a file you delete stops being published even while a note still names it.

### Wikilink autocomplete

In the editor or split view, typing `[[` opens a popup with workspace files. Keep typing to filter, press **Tab** or **Enter** to insert; the closing `]]` is added for you. Open this file in split view (`Cmd+E` cycles modes) and try typing `[[Co` to see it.

## Jupyter Notebooks

Glyph opens `.ipynb` files directly — no Jupyter required. Open `Notebook.ipynb` from the file tree (or run `glyph samples/Notebook.ipynb`) to see it. Notebooks are read-only and render each cell in order:

- **Markdown cells** get the full markdown pipeline above — math, code, Mermaid, alerts, the lot.
- **Code cells** are syntax-highlighted using the notebook's kernel language, with an `In [n]:` prompt in the gutter.
- **Outputs** render under their cell by richest type: images (`image/png`, `image/jpeg`, `image/svg+xml`), sanitised HTML, markdown, and plain text. Stream output and exception tracebacks keep their ANSI colours instead of showing raw escape codes. An `Out [n]:` prompt marks execution results.

Interactive outputs (Plotly, Vega, Jupyter widgets) aren't rendered yet — they show a short placeholder. Notebooks can't be edited in Glyph, so the mode toggle stays read-only: **view** shows the rendered cells, **edit** shows the raw `.ipynb` JSON as a syntax-highlighted source view, and **split** shows the JSON source and rendered cells side by side.

Notebooks are a core plugin: switch it off under **Settings → Plugins → Core plugins** and `.ipynb` files show their JSON source instead, without loading the notebook viewer.

---

## Canvas

Glyph opens [JSON Canvas](https://jsoncanvas.org) (`.canvas`) files as an infinite, pan-and-zoom board. Open `canvas-demo.canvas` from the file tree (or run `glyph samples/canvas-demo.canvas`) to see it.

- **Cards** render markdown text, embedded images, links, and labelled groups.
- **Connections** are drawn as arrows between card sides, with optional labels.
- **Navigate** by scrolling to pan and `Cmd/Ctrl`+scroll (or pinch) to zoom; the toolbar has zoom and fit-to-content controls.

The mode toggle switches between reading and editing (split is hidden for canvas — the board itself is the editor):

- **View** is the read-only board.
- **Edit** is the full editor — drag to move cards, drag the corner handle to resize, drag a side connector to draw an edge, double-click a card to edit its markdown (or a link's URL, or a group's label) inline, and double-click a connection to label it. Use the selection toolbar to recolour (six presets or any custom colour) or delete. Dragging a group carries every card inside it, so groups work as movable regions, not just backdrops. Double-click empty board space to drop a new card right there, or use the `+ Card` / `+ Group` / `+ Link` toolbar buttons; `Delete`/`Backspace` removes the selection. Right-click works everywhere: empty space offers New card / New group / New link at the cursor, a card offers edit, colour, and delete, and a connection offers label editing and delete. Edits save as standard `.canvas` JSON (interoperable with Obsidian) and undo/redo with `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z`.

Canvas boards integrate with the rest of the app: `File → Export` saves the board as a vector HTML page or a board-sized vector PDF that mirror the spatial layout, or linearises the cards into a Word or EPUB document; task-list checkboxes on cards are clickable in both view and edit mode, AI actions and read aloud read the board's cards rather than its JSON, and canvases sync and back up like any other workspace file.

Create a fresh board from the file tree: right-click a folder (or the empty panel) and choose **New Canvas**.

---

## AI Assistant

Glyph ships an AI chat that converses about the open document with streaming replies, docked beside the text. Configure a provider in Settings → AI (a local Ollama server needs no API key; Claude and OpenAI take yours), then open the chat with the sparkle button in the header or `Cmd+Shift+A`.

- **Quick actions** — Summarize / Explain / Translate / Simplify the document from the chips, the AI menu, or the right-click menu (select text first to run them on just the selection).
- **Locate quotes** — when the assistant quotes the document, click *Show in document* to scroll to and flash the passage.
- **Read aloud** — hover an assistant reply for Copy and Read Aloud.
- **Reads your notes**: with a workspace open, the assistant can find backlinks, resolve wikilinks, and read other notes to answer, listing each lookup above its reply. It only reads, and Settings → AI turns it on or off for each provider.

Open [AI Playground](AI%20Playground.md) for a guided set of prompts to try against prepared content: a story to question, a table to interrogate, code to explain, and a Persian paragraph for right-to-left answers.

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd+O` | Open file(s) |
| `Cmd+Shift+O` | Open folder |
| `Cmd+Shift+T` | Open today's note |
| `Cmd+K` | Command palette |
| `Cmd+G` | Workspace graph |
| `Cmd+P` | Print / Export to PDF |
| `Cmd+F` | Find in document |
| `Cmd+Shift+F` | Search in workspace, in the sidebar |
| `Cmd+=` / `Cmd+-` | Zoom the current tab in / out (or `Cmd`+scroll) |
| `Cmd+0` | Reset this tab's zoom |
| `Cmd+Z` / `Cmd+Shift+Z` | Undo / redo task checkbox toggles |
| `Cmd+Shift+PageUp` / `Cmd+Shift+PageDown` | Move tab left / right |
| `Cmd+Alt+Left` / `Cmd+Alt+Right` | Go back / forward through visited notes and headings |
| `Cmd+B` | Toggle sidebar |
| `Cmd+.` | Focus mode: only the document (`Esc` leaves) |
| `Cmd+Shift+A` | AI chat |
| `Cmd+,` | Settings |

*Try pressing `Cmd+F` to search this document, or `Cmd+P` to print / save as PDF. Use `File → Export` to save this page as HTML, Word (DOCX), EPUB, or PDF — math, code highlighting, tables, and images are carried straight from the rendered view.*
