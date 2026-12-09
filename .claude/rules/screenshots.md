# Screenshot Rules

A PR whose change a person can see shows it: a **before** and an **after** of the same view, side by side in the PR's Screenshots section. That covers the app UI, rendered Markdown, exported files (HTML, PDF, EPUB, DOCX, website), and the web viewer. CLI output people read gets the same before and after as text, in code blocks.

"Not applicable" fits only a change nobody can see (CI, tests, a refactor with identical output); say why in one line. "The app was not launched" is not a reason: capture headlessly, as below.

## What to capture

- **Before** is the base commit (`git merge-base HEAD origin/main`), **after** the branch head. Keep the document, viewport size, theme, language and platform the same, so the change is the only difference. A new feature's before is the same view without it.
- Shoot each state the change touches: light and dark when colors change, a right-to-left locale (`fa`) when layout moves, the error or empty state when that is what changed. A fix's before shows the bug.
- Crop to what changed, plus enough around it to place it.
- Use `samples/` or made-up content only. The images stay public for good: no personal paths, account names, other windows or the user's own files.
- Look at every image before attaching it, and retake a wrong state or a half-rendered view.

## Capturing without a window

Never launch the app on the user's desktop without asking: its window steals their focus. Capture headlessly with the repo's `@playwright/test` (Edge through `channel: "msedge"` on Windows, or its WebKit):

- Bundle the code under test with esbuild, aliasing `@` to `src/`. For the before, alias it to a copy of the base: `git archive <base> src src-tauri/*.json package.json | tar -x -C <dir>`.
- Give the page the real styles: build `src/styles/app.css` with Vite and `@tailwindcss/vite`, plus the CSS of any plugin involved.
- For an export, write the file and screenshot it the way a reader opens it.
- For the whole app window, drive the built app with the run-glyph skill (`.claude/skills/run-glyph/SKILL.md`): on Linux it runs on a hidden display, so it takes no one's focus.
- Only for what a page cannot show (native menus, OS dialogs, window chrome), ask before launching the app. If the user declines, name the missing state in the Screenshots section.

## Attaching

No GitHub API puts an image in a PR description, so the images go in this repo under a hidden ref. It is not a branch: clones and `main` never carry it, and no CI runs. Each set gets its own ref, so earlier links keep working.

Run it from the checkout, on the PR's branch, with `shots` set to a folder holding only the images (named for what they show, such as `before-dark.png`):

```bash
tree=$(for p in "$shots"/*.png; do printf '100644 blob %s\t%s\n' "$(git hash-object -w --no-filters "$p")" "${p##*/}"; done | git mktree)
commit=$(git commit-tree "$tree" -m "docs: before and after screenshots")
git push origin "$commit:refs/screenshots/$(git branch --show-current)/${commit:0:12}"
```

Link each file as `https://raw.githubusercontent.com/hamidfzm/glyph/<commit>/<file>`, with alt text that says what the image shows:

```md
| Before | After |
| --- | --- |
| ![Before: <what it shows>](<url>) | ![After: <what it shows>](<url>) |
```
