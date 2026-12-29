# Brand tokens

Glyph's visual identity, **Cobalt Ink**: a cool neutral ground, one pigment accent, and an editorial reading face. This file is the single reference. The app implements the palette in `src/styles/app.css`, the tokens derived from it in `src/styles/tokens.css` and the reading face in `src/styles/platform.css`, applied in `src/styles/markdown.css`; the marketing site (`glyph-md/glyph-md.github.io`, `src/styles/global.css`) is to mirror these values rather than define its own; it still carries its old warm palette and is updated separately, since it lives in another repo.

## Palette

| Role | Light | Dark |
| --- | --- | --- |
| Surface | `#ffffff` | `#191b23` |
| Surface, secondary | `#f6f7fa` | `#13151c` |
| Surface, tertiary | `#eceef4` | `#232733` |
| Text, primary | `#202332` | `#eceff9` |
| Text, secondary | `#636a7d` | `#a3abc0` |
| Text, tertiary | `#636a7d` | `#a3abc0` |
| Hairline | `#e6e8ef` | `#303441` |
| Accent | `#2f4fe0` | `#93a8ff` |
| Accent, hover | `#2540c4` | `#aab9ff` |
| Accent fill, under white text | `#2f4fe0` | `#4263eb` |
| Accent fill, hover | `#2540c4` | `#3855d4` |

The ground is deliberately cool and near-neutral, so the accent is the only pigment on screen. The document is lighter than the ground around it in both themes: the sidebar, bars and panels sit on the secondary surface, which is darker than the page. Anything that floats (menus, popovers) uses `--glyph-raised`, and hover uses `--glyph-hover`, so neither depends on which surface is lighter. A color scheme may order them the other way, as the bundled ones do.

Every text color reaches the 4.5:1 AA threshold on all three surfaces, and white reaches it on the accent fill. `src/styles/contrast.test.ts` fails when a value stops doing so.

The accent and its fill are separate because one value cannot do both jobs in dark: the accent is light enough to read as text (7.60:1 on the page), which leaves white on it at 2.26:1. So white text always sits on `--glyph-accent-fill`, never on `--color-accent`. A color scheme sets only the accent, and its fill follows that (`ColorSchemeStyle.tsx`). So does a stylesheet a plugin adds through `ctx.ui.addStyles`, when a rule on `:root` or `.dark` sets `--color-accent` (`ownAccentFill.ts`); a theme written any other way sets `--glyph-accent-fill` itself, on `:root.dark` for dark, which a plain `.dark` rule does not outrank.

A selected row is `--glyph-accent-soft`, the accent mixed into the page surface. It is opaque on purpose: secondary text has to read on it whether the row sits in the sidebar or in a dialog. A note callout takes the accent too (`--color-alert-note` is the accent, not a blue of its own).

### Code blocks

The default code theme (`src/styles/highlight.css`) draws on its own dark ground in both app themes: `#171c2c` in light and `#101219` in dark, with `#edf1ff` text. It owns the block by setting `--glyph-code-bg` and the values beside it; the other code themes leave them unset, so their blocks sit on the secondary surface as before. Every color in the default theme reaches 4.5:1 on both grounds, and `src/styles/document.test.ts` fails when one stops doing so.

## Type

| Role | Stack |
| --- | --- |
| Reading (document body) | per platform, see `src/styles/platform.css` |
| Interface (chrome) | per platform, see `src/styles/platform.css` |
| Code | `'SF Mono', 'Fira Code', 'Cascadia Code', 'JetBrains Mono', monospace` (`markdown.css`; `FONT_FAMILY_MAP.mono` and a few `ui-monospace` fallbacks differ, and are not kept in step) |

The reading face is chosen per platform, because "best for reading" is not the same face everywhere and a single stack resolves badly somewhere:

| Platform | Reading face |
| --- | --- |
| macOS | SF Pro Text (the system face) |
| iOS | New York, then Iowan Old Style / Charter |
| Windows | Segoe UI Variable, then Segoe UI |
| Linux | Noto Serif, then DejaVu / Liberation |
| Unknown | Georgia |

macOS reads in the system face: next to native apps the New York serif read as foreign, so desktop Mac prose uses SF Pro Text while iOS keeps the serif. Windows likewise reads in its interface face, so the document, the editor's chrome and the panels are one voice. Readers who want a different face set it in Settings, which overrides the platform default.

All are system stacks; Glyph bundles no font files.

### Arabic script

The Latin reading faces are not Latin-only: the Noto and Apple text faces each carry their own Arabic, cramped and designed as an afterthought. Persian therefore rendered in whatever the Latin face happened to include, and appending a better face to the end of the stack would never have been reached. So `platform.css` declares an Arabic face per platform as a `@font-face` family with a `unicode-range` (Arabic blocks, presentation forms, ZWNJ) and puts it **first**, in `--glyph-arabic-font`: SF Arabic / Geeza Pro on Apple, Segoe UI on Windows, Vazirmatn / Noto Naskh Arabic elsewhere. The range keeps it off Latin, so English prose is byte-identical to before; every stack leads with it, including the ones the font setting builds in `settingsDisplay.ts` and `--glyph-font` for the interface. A reader's own custom face still wins over it: someone who names a Persian font means it.

Swapping the face changes the apparent size, because Arabic body height is not the em box. `size-adjust` on the `@font-face` is the calibration knob. Measured on Windows at 100px: Segoe UI's Arabic body is 54, so the Windows face carries `size-adjust: 96%`, which keeps Persian at the 52 readers had when Calibri was the reading face. The Apple and Noto faces are unmeasured and sit at 100%; measure the same way and set them if Persian reads off on those platforms.

Han is still uncovered: Chinese prose falls through to the platform's generic `serif` (Songti, SimSun).

Two export targets cannot carry the reading face: PDF (pdfmake ships Roboto only, and other faces need embedded font files) and DOCX (no default run font is set). HTML, EPUB, the site export, and print all get it. A reader's *chosen* font reaches print, which drives the live document, but no file export: `collectStyles` serialises stylesheets and the choice is written as an inline style on `<html>`, so exported files always show the default reading face. Where a platform reads in a serif (Linux, iOS, unknown), that face is also what separates the document from the interface.

### Interface sizes

The interface uses five sizes, set in `src/styles/tokens.css`: 11.5, 12, 13, 14 and 20px. The corner tokens in `src/styles/platform.css` are 6, 8 and 12px; some surfaces set their own, such as 7px on tabs and sidebar rows, 10px on menus and toasts, and 14px on dialogs and the palette. The document's own sizes are relative to the reader's font size and are not part of this scale.

## The mark

A **pilcrow** in white on a cobalt superellipse tile. The pilcrow is the printer's mark for a paragraph, so the icon is itself a glyph: the thing the app is named for and the thing it renders. It also avoids the initial-in-a-rounded-square that most editors reach for.

The outline is the pilcrow from **Source Serif 4** (SIL Open Font License 1.1), which permits derived artwork. No font file ships with the app; the glyph is flattened to a path in the master.

- Master: `src-tauri/icons/icon.svg`, with `src-tauri/icons/icon-foreground.svg` for the Android adaptive layer.
- Regenerate every raster with `pnpm icons`, which reads `icon-manifest.json`.
- `tauri icon` writes the desktop set and the `src-tauri/gen/` mobile projects, but **not** `src-tauri/icons/android/`, `src-tauri/icons/ios/`, or `public/favicon.png`. Those are copied from the generated output, or a mobile re-init silently restores the old mark.
- The Android foreground is sized by `icon-foreground.svg` alone, at 59% of the canvas, inside the 66% safe zone a launcher guarantees. `android_fg_scale` stays at 100 so the scale lives in one place; setting both multiplies them and shrinks the mark.
- iOS icons are square, full-bleed and **opaque**. Apple applies its own mask, so no rounded corners are baked in, and an alpha channel fails App Store validation even when every pixel is opaque. Flatten onto the tile colour after regenerating.

## Adding or changing a token

Some values carry the accent as a separate literal and do **not** follow `var(--color-accent)`. Change them together or the app ends up half-recoloured:

- `--glyph-canvas-selection` (`src/plugins/core/canvas/canvas.css`): the accent at 45%, as a plain rgba.
- `--color-banner-bg` (`src/styles/app.css`): a hand-mixed accent tint for the notices over the document.
- The `read("--color-accent", …)` fallbacks in `src/plugins/core/graph/graphDraw.ts`.
- The dark accent fill in `src/styles/tokens.css`.
- `ACCENT` and `GROUND` (`src/plugins/core/maps/mapSvg.ts`): the light palette for the still map a PDF, an exported website and a print from the dark theme get, which stands outside the map block the theme's colors apply to.
- `LINK_COLOR` (`src/lib/export/pdfInline.ts`), used by both PDF paths: pdfmake cannot read custom properties, and pages export on white even in dark mode, so this one is the *light* accent.
- The reading stacks in `src/styles/platform.css`. A test in `settingsDisplay.test.ts` fails if a platform loses its face.
- The pre-paint splash colours in `index.html`, which run before any stylesheet loads.
- `SURFACE_LIGHT` and `SURFACE_DARK` in `src-tauri/crates/preview-handler/src/theme.rs`: the page surface the Windows preview pane paints before the page loads. A Rust test fails when they drift from `app.css`, so a palette change runs the `src-tauri` gates too.
- On the website: the `theme-color` meta in `src/layouts/Base.astro`, plus the mark in `public/favicon.svg` and its inline duplicate in `src/components/Logo.astro`.

Not part of the brand, and deliberately left alone: the `#0969da` values in `src/lib/export/html.ts` and `src/lib/export/site/themes.ts`. Those are the GitHub theme for documents users export, not Glyph's own chrome.
