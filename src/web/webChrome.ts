import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from "@/components/layout/emptyStateStyles";
import { MARKDOWN_EXTENSIONS } from "@/lib/extensionConfig";
import { i18n } from "@/lib/i18n";

// A constant drawing, on the icon grid the app's own icons use (24 units, stroke 2).
const MOON_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15A9 9 0 0 1 9 4a8 8 0 1 0 11 11z"/></svg>';

const TOOLBAR_BUTTON_CLASS = `${SECONDARY_BUTTON_CLASS} disabled:opacity-50 disabled:pointer-events-none`;

export interface WebChrome {
  emptyState: HTMLElement;
  fileInput: HTMLInputElement;
  copyButton: HTMLButtonElement;
  imagesButton: HTMLButtonElement;
  folderInput: HTMLInputElement;
  status: HTMLElement;
  /** Pressed while the page is dark. */
  themeButton: HTMLButtonElement;
}

/** The toolbar above the document and the empty state shown in its place, inserted before `root`. */
export function createWebChrome(root: HTMLElement): WebChrome {
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.hidden = true;
  fileInput.accept = MARKDOWN_EXTENSIONS.map((extension) => `.${extension}`).join(",");

  const openButton = button(i18n.t("emptyState.openFile"), TOOLBAR_BUTTON_CLASS);
  const copyButton = button(i18n.t("preview.copyLink"), TOOLBAR_BUTTON_CLASS);
  copyButton.disabled = true;
  const imagesButton = button(i18n.t("preview.showImages"), TOOLBAR_BUTTON_CLASS);
  imagesButton.hidden = true;
  // A folder input rather than the File System Access API, which Safari and Firefox lack.
  const folderInput = document.createElement("input");
  folderInput.type = "file";
  folderInput.hidden = true;
  folderInput.webkitdirectory = true;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  // After the status line, which takes the row's spare width, so it sits at the far end.
  const themeButton = button("", TOOLBAR_BUTTON_CLASS);
  themeButton.innerHTML = MOON_ICON;
  themeButton.title = i18n.t("preview.darkTheme");
  themeButton.setAttribute("aria-label", i18n.t("preview.darkTheme"));
  const header = document.createElement("header");
  header.append(openButton, copyButton, imagesButton, status, themeButton, fileInput, folderInput);

  const heading = document.createElement("h1");
  heading.textContent = i18n.t("emptyState.openHeading");
  const hint = document.createElement("p");
  hint.textContent = i18n.t("preview.dropHint");
  const emptyOpenButton = button(i18n.t("emptyState.openFile"), PRIMARY_BUTTON_CLASS);
  // A second <main>: the viewer shows either it or `root`, never both.
  const emptyState = document.createElement("main");
  emptyState.append(heading, hint, emptyOpenButton);

  for (const opener of [openButton, emptyOpenButton]) {
    opener.addEventListener("click", () => fileInput.click());
  }
  // html and body do not scroll, so the keyboard reaches the document only
  // through a focusable scroller.
  root.tabIndex = 0;
  root.hidden = true;
  root.before(header, emptyState);
  return { emptyState, fileInput, copyButton, imagesButton, folderInput, status, themeButton };
}

function button(label: string, className: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  return element;
}
