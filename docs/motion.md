# Motion, Surfaces, and Press States

Glyph's interaction foundation (issue #529): duration and easing tokens, an interruptible spring layer, translucent materials for the sidebar, and instant press feedback. All motion animates only `transform` and `opacity`, and everything respects `prefers-reduced-motion` (see the global reset in `src/styles/app.css`) and `prefers-reduced-transparency` (fallbacks in `src/styles/motion.css`). Two things keep moving under reduced motion: a busy indicator, which reads as a hung app when frozen, and the short fade of a wikilink's hover preview.

## What moves, and for how long

Motion says where something came from; it never makes the user wait. The tokens are in `src/styles/tokens.css`:

| Token | Value | For |
| --- | --- | --- |
| `--glyph-fast` | 120 ms | a fade (the tooltip, the scrim behind a prompt, the way out of focus mode) and the press of a button |
| `--glyph-med` | 160 ms | a small move: a switch's thumb, a prompt |
| `--glyph-slow` | 200 ms | something arriving from the edge: a toast |
| `--glyph-ease` | `cubic-bezier(0.23, 1, 0.32, 1)` | the easing of a move |

Settings and the palette open and close on a spring instead (below), tuned to be within 1% of their end in the same 200 ms.

- **What a key opens does not animate.** `src/lib/inputModality.ts` knows whether the last input was a key. After one, the surfaces on a spring snap open and closed, prompts and Workspace Settings skip their entrance, a switch does not slide, and the tooltip of a focused button is there at once. A toast always arrives: it reports the end of some work, not the key.
- **Colors change at once.** Hover, selection and focus are states, not movement, so they carry no transition. `src/styles/motion.test.ts` holds the settings, palette, floating, focus mode, workspace search and motion stylesheets to these rules. The tab bar, the sidebar, the editor, the document and the image viewers still ease some colors.
- **Tooltips** (`src/components/layout/TooltipLayer.tsx`) wait half a second on the first button and not at all on the one beside it. A shell button takes part by carrying `data-tip`, and `data-tip-command` for the shortcut, instead of `title`. File rows, the image viewers, buttons inside the document and plugin buttons outside the header keep the native one.

## Springs (`src/lib/spring.ts`)

Springs are parameterized as **response** (seconds, lower = snappier) and
**damping ratio** (1 = critically damped, no overshoot). `SPRING_DEFAULT`
(`response 0.3, dampingRatio 1`) fits what follows a gesture and
`SPRING_SURFACE` (`response 0.1`) what opens over the page; reserve damping below 1 for
surfaces the user just flicked. There is no fixed duration anywhere: settle
time emerges from the parameters, and a spring can be retargeted mid-flight
without a jump because it always continues from its current value and velocity.

- `stepSpring` / `isSettled`: the pure integrator.
- `createSpringAnimation`: the rAF driver. `animateTo(target, velocity?)`
  retargets (the optional velocity is the gesture handoff), `moveTo(value)`
  hands the value to a drag, `stop()` freezes in place (grabbing a moving
  surface). `snapTo(target)` arrives at once and settles, which is also what
  `animateTo` does under reduced motion.

## Presence (`src/hooks/useSpringPresence.ts`)

Mount/unmount with a real exit phase. The hook writes `--presence` (0 closed,
1 open) on the bound element each frame, and marks the element `inert` while
exiting so a dismissing surface can't take clicks, keystrokes, focus, or
screen-reader attention; the surface's CSS maps `--presence` onto
transform/opacity (see the mappings in `src/styles/motion.css`). Used by the
command palette and the settings modal. Enter and exit run along the same
path, and reopening mid-close reverses from wherever the surface currently is.

## The gesture sheet (`src/hooks/useDrawerGesture.ts`)

The compact sidebar drawer is the first momentum surface: springs in on mount,
tracks a horizontal drag 1:1 (vertical scrolls win via an axis threshold),
rubberbands past the open edge, and on release projects the momentum
(`project` in `src/lib/gesture.ts`) to decide open vs dismiss, handing the
release velocity to the settle spring. Dismissals registered in
`useSidebarLayout`'s `drawerDismissals` let `closeCompactPanels` (backdrop
tap, opening a file) play the same exit spring before unmounting.

## Surfaces and materials

Dialogs, the command palette, menus and toasts are solid: `--glyph-raised` with `--glyph-shadow-pop`, and `--glyph-scrim` over the page behind a dialog (all in `tokens.css`). A theme that sets only the `--color-*` palette therefore themes them too.

The sidebar is the translucent layer. The compact drawer always sits on `--glyph-material-bg` (`app.css`) blurred by `--glyph-material-blur`, because the document passes behind it; the docked sidebar blurs per platform through `--glyph-sidebar-filter` (macOS vibrancy, `none` elsewhere, both in `platform.css`). `prefers-reduced-transparency` swaps both for a solid surface; tune a platform's treatment through the variables rather than per component. `--glyph-material-edge` is the light catching a surface's top edge.

## Press states

Feedback lands on pointer-down, never on release:

- Button-like controls compress: the `pressable` class (or the grouped
  `:active` rules in `motion.css` for stylesheet-styled controls).
- Rows and list items tint: `--glyph-press`, next to `--glyph-hover` for their
  hover.

New interactive controls get one of these on day one.
