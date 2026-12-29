// The CSS and JavaScript a standalone or multi-page export ships alongside the
// rendered markdown: layout overrides, the dark-mode toggle, the site nav and
// outline columns, and the outline scroll spy. Kept apart from the document
// builder in html.ts, which only assembles them into a page.

import { DOCUMENT_VIEW_CLASS } from "@/lib/documentBody";
import { type LightboxLabels, lightboxScript } from "./site/lightboxScript";

// The app's base styles lock the shell to the viewport (`html, body, #root {
// height: 100%; overflow: hidden }`) and the markdown body is normally laid out
// inside a separate scroll container. A standalone page has neither, so reset
// to normal document flow and give the content a centered, padded column. The
// floating theme toggle is hidden when printing.
export const LAYOUT_OVERRIDES = `
/* Native controls (checkboxes, scrollbars) follow the toggled class, not just
   the OS preference — without this the dark toggle leaves them light. */
:root { color-scheme: light; }
:root.dark { color-scheme: dark; }
html, body { height: auto; min-height: 100%; overflow: visible; }
body { margin: 0; padding: 2rem 1.25rem; }
.markdown-body, .${DOCUMENT_VIEW_CLASS} { max-width: 820px; height: auto; margin: 0 auto; overflow: visible; }
#glyph-theme-toggle { position: fixed; top: 1rem; right: 1rem; z-index: 1000; width: 2.4rem; height: 2.4rem; display: flex; align-items: center; justify-content: center; border-radius: 9999px; border: 1px solid var(--color-border, #d0d0d0); background: var(--color-surface, #fff); color: var(--color-text-primary, #1d1d1f); font-size: 1.1rem; line-height: 1; cursor: pointer; box-shadow: 0 1px 4px rgba(0,0,0,0.15); transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), background-color 150ms ease; }
#glyph-theme-toggle:hover { background: var(--color-hover, rgba(175, 184, 193, 0.2)); }
#glyph-theme-toggle:active { transform: scale(0.92); }
#glyph-theme-toggle:focus-visible { outline: 2px solid var(--color-accent, #0969da); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  #glyph-theme-toggle { transition: none; }
  #glyph-theme-toggle:active { transform: none; }
}
@media print {
  #glyph-theme-toggle { display: none; }
  /* On screen code blocks scroll; when printed they wrap so nothing is clipped. */
  .markdown-body pre, .${DOCUMENT_VIEW_CLASS} pre, .markdown-body pre code, .${DOCUMENT_VIEW_CLASS} pre code { white-space: pre-wrap; overflow-wrap: anywhere; overflow-x: visible; }
}`;

// Theme handling for the standalone file. A stored choice (the toggle button)
// wins; otherwise it follows the reader's OS preference. The apply() runs in
// <head> before paint to avoid a flash; the button is wired on DOMContentLoaded.
// The app's dark styles are class-based, so toggling `.dark` reuses them all.
export const THEME_SCRIPT = `(function(){try{var root=document.documentElement,KEY='glyph-export-theme',mq=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)');function stored(){try{return localStorage.getItem(KEY)}catch(e){return null}}function apply(){var s=stored();root.classList.toggle('dark',s==='dark'||(s===null&&!!mq&&mq.matches))}apply();if(mq&&mq.addEventListener)mq.addEventListener('change',function(){if(stored()===null)apply()});document.addEventListener('DOMContentLoaded',function(){var b=document.getElementById('glyph-theme-toggle');if(!b)return;b.addEventListener('click',function(){var d=!root.classList.contains('dark');root.classList.toggle('dark',d);try{localStorage.setItem(KEY,d?'dark':'light')}catch(e){}})})}catch(e){}})();`;

export const THEME_TOGGLE_BUTTON = `<button id="glyph-theme-toggle" type="button" aria-label="Toggle dark mode" title="Toggle dark mode">\u{25D1}</button>`;

// Outline scroll spy for site pages: marks the outline link of the section
// currently in view (.active). The active section is the last heading above
// a fixed reading line, updated at most once per frame; no-op on pages
// without an outline.
const OUTLINE_SPY_SCRIPT = `(function(){document.addEventListener('DOMContentLoaded',function(){var outline=document.querySelector('.glyph-site-outline');if(!outline)return;var targets=[];var anchors=outline.querySelectorAll('a[href^="#"]');for(var i=0;i<anchors.length;i++){var id=decodeURIComponent(anchors[i].getAttribute('href').slice(1));var el=document.getElementById(id);if(el)targets.push({a:anchors[i],el:el})}if(!targets.length)return;var active=null;function update(){var line=window.scrollY+96;var atEnd=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2;var current=targets[0];for(var i=0;i<targets.length;i++){if(targets[i].el.getBoundingClientRect().top+window.scrollY<=line)current=targets[i]}if(atEnd)current=targets[targets.length-1];if(current===active)return;if(active)active.a.classList.remove('active');current.a.classList.add('active');active=current}var ticking=false;function onScroll(){if(ticking)return;ticking=true;requestAnimationFrame(function(){ticking=false;update()})}window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('resize',onScroll,{passive:true});update()})})();`;

// Remembers which nav folders the reader opened or closed, per browser tab
// (sessionStorage, so a new tab or visit starts from the default). Folders
// holding the current page are rendered open and stay open; every other
// folder takes its remembered state. The snapshot is taken on pagehide, not
// per toggle event: restoring a folder queues a toggle that a quick click can
// coalesce away, losing the reader's choice.
export const NAV_STATE_SCRIPT = `(function(){document.addEventListener('DOMContentLoaded',function(){
  var nav=document.querySelector('.glyph-site-nav');if(!nav)return;
  var KEY='glyph-site-nav',state={};
  try{state=JSON.parse(sessionStorage.getItem(KEY)||'{}')||{}}catch(e){}
  var folders=nav.querySelectorAll('details[data-path]');
  folders.forEach(function(d){if(!d.open&&state[d.getAttribute('data-path')]===true)d.open=true});
  window.addEventListener('pagehide',function(){
    folders.forEach(function(d){state[d.getAttribute('data-path')]=d.open});
    try{sessionStorage.setItem(KEY,JSON.stringify(state))}catch(e){}
  });
})})();`;

/**
 * Chrome CSS shared by every generated site page (viewport reset, theme
 * toggle, nav/outline layout). The site exporter appends it once to the
 * shared style.css instead of inlining it into each page; single-file
 * exports keep it inline and stay self-contained.
 */
export function siteChromeCss(): string {
  return `${LAYOUT_OVERRIDES}${SITE_LAYOUT}`;
}

/**
 * Script shared by every generated site page, written once as the site's
 * site.js: the theme toggle (loaded synchronously from <head> so the dark
 * class is applied before first paint, exactly like the inline variant) plus
 * the outline scroll spy, the nav folder memory, and the image lightbox. Single-file exports inline
 * only the theme script.
 */
export function siteChromeScript(lightboxLabels: LightboxLabels): string {
  return `${THEME_SCRIPT}
${OUTLINE_SPY_SCRIPT}
${NAV_STATE_SCRIPT}
${lightboxScript(lightboxLabels)}`;
}

// Site layout for the multi-page export: sticky nav tree beside the content
// column, plus an optional per-page outline column on the far side. Nav
// stacks on narrow viewports; the outline hides instead (a heading list at
// the bottom of the page is useless). Only emitted when a page has nav markup.
// Fragment jumps scroll smoothly and land clear of a sticky header
// (scroll-margin-top); both respect prefers-reduced-motion.
export const SITE_LAYOUT = `
html { scroll-behavior: smooth; }
.markdown-body [id] { scroll-margin-top: 5rem; }
.glyph-site { display: flex; gap: 2.5rem; max-width: 1360px; margin: 0 auto; align-items: flex-start; }
.glyph-site-nav { position: sticky; top: 1rem; flex: 0 0 230px; max-height: calc(100vh - 2rem); overflow-y: auto; overscroll-behavior: contain; font-size: 0.875rem; padding-bottom: 1rem; }
.glyph-site-nav ul { list-style: none; margin: 0; padding-left: 0; }
.glyph-site-nav details > ul { padding-left: 0.875rem; }
.glyph-site-nav li { margin: 0; }
.glyph-site-nav summary { display: flex; align-items: center; gap: 0.35rem; padding: 0.28rem 0.5rem; border-radius: 6px; cursor: pointer; user-select: none; list-style: none; font-weight: 600; color: var(--color-text-primary, inherit); }
.glyph-site-nav summary::-webkit-details-marker { display: none; }
.glyph-site-nav summary::before { content: ""; width: 0.4em; height: 0.4em; flex: none; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; opacity: 0.55; transform: rotate(-45deg); transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1); }
.glyph-site-nav details[open] > summary::before { transform: rotate(45deg); }
.glyph-site-nav a { display: block; padding: 0.28rem 0.5rem; border-radius: 6px; text-decoration: none; color: var(--color-text-secondary, #57606a); transition: color 150ms ease, background-color 150ms ease; }
.glyph-site-nav a:hover { color: var(--color-text-primary, #1f2328); }
.glyph-site-nav a[aria-current="page"] { color: var(--color-accent, #0969da); font-weight: 600; }
.glyph-site-nav a:focus-visible, .glyph-site-nav summary:focus-visible, .glyph-site-outline a:focus-visible { outline: 2px solid var(--color-accent, #0969da); outline-offset: -2px; }
.glyph-site-main { flex: 1 1 auto; min-width: 0; }
.glyph-site-main .markdown-body { margin: 0; }
.glyph-site-header { max-width: 1320px; margin: 0 auto 1.25rem; font-size: 1.05rem; }
.glyph-site-header a { color: var(--color-text-primary, inherit); font-weight: 600; text-decoration: none; }
.glyph-site-outline { position: sticky; top: 1rem; flex: 0 0 210px; max-height: calc(100vh - 2rem); overflow-y: auto; overscroll-behavior: contain; font-size: 0.8125rem; }
.glyph-site-outline ul { list-style: none; margin: 0; padding: 0; }
.glyph-site-outline li { margin: 0; }
.glyph-site-outline a { display: block; padding: 0.22rem 0 0.22rem 0.85rem; border-left: 2px solid transparent; text-decoration: none; color: var(--color-text-secondary, #57606a); transition: color 150ms ease, border-color 150ms ease; }
.glyph-site-outline a:hover { color: var(--color-text-primary, #1f2328); }
.glyph-site-outline a.active { color: var(--color-accent, #0969da); border-left-color: var(--color-accent, #0969da); }
.glyph-outline-l3 a { padding-left: 1.6rem; }
.glyph-outline-l4 a, .glyph-outline-l5 a, .glyph-outline-l6 a { padding-left: 2.35rem; }
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  .glyph-site-nav summary::before, .glyph-site-nav a, .glyph-site-outline a { transition: none; }
}
@media (max-width: 1024px) { .glyph-site-outline { display: none; } }
@media (max-width: 768px) {
  .glyph-site { flex-direction: column; }
  .glyph-site-nav { position: static; flex: none; width: 100%; }
}
/* The lightbox covers the floating theme toggle. */
.lightbox-overlay { z-index: 1001; }
@media print { .glyph-site-header, .glyph-site-nav, .glyph-site-outline { display: none; } }`;

/**
 * Wrap prepared body HTML and collected CSS into a standalone, offline HTML
 * document. The page scrolls like a normal web page and includes a light/dark
 * toggle that persists a choice and otherwise follows the reader's system
 * preference (falling back to the export-time theme without JS). The body
 * wrapper class mirrors the app shell so bundled styles apply unchanged.
 */
