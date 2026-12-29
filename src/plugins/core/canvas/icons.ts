// Markup, not components: a plugin hands the host its icons as SVG text.
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const CANVAS_ICON = svg(
  '<rect x="3" y="4" width="8" height="6" rx="1.5"/><rect x="13" y="14" width="8" height="6" rx="1.5"/><path d="M11 7h4a2 2 0 0 1 2 2v5"/>',
);

export const NEW_CANVAS_ICON = svg(
  '<rect x="3" y="4" width="8" height="6" rx="1.5"/><path d="M11 7h4a2 2 0 0 1 2 2v1.5"/><path d="M17 14v6"/><path d="M14 17h6"/>',
);
