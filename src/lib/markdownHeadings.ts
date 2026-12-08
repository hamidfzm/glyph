// Parse ATX headings from markdown, skipping fenced code blocks so that `#`
// comment lines inside ``` / ~~~ snippets are not mistaken for headings. Shared
// by note-embed section slicing (`extractHeadingSection`) and export titles
// (`deriveExportMeta`). It reads source lines, not what they render as: the
// Outline, whose ids must match the document, uses `markdownOutline`.
// Opening sequence only: a `(.*)$` tail backtracks quadratically when `.` stops at `\r` or U+2028.
const ATX = /^(#{1,6})\s+/;
const FENCE = /^\s{0,3}(```+|~~~+)/;

export interface MarkdownHeading {
  level: number;
  text: string;
  /** 0-based index into `splitLines(md)`. */
  line: number;
}

// Every CommonMark line ending (CRLF, CR, LF); a leftover `\r` defeats ATX's `.*$`.
// One leading BOM goes too, as micromark drops it; kept, it would sit before a line-1 `#`.
export function splitLines(md: string): string[] {
  return md.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
}

export function parseHeadings(md: string): MarkdownHeading[] {
  const headings: MarkdownHeading[] = [];
  const lines = splitLines(md);
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const fenceMatch = lines[i].match(FENCE);
    if (fenceMatch) {
      // ponytail: match on fence char only, not run length; nested longer
      // fences (```` wrapping ```) close early. Track length if that ever bites.
      const marker = fenceMatch[1][0];
      if (fence === null) fence = marker;
      else if (marker === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;

    const m = ATX.exec(lines[i]);
    if (!m) continue;
    const content = lines[i].slice(m[0].length).trimEnd();
    // A terminator inside the text (a lone-CR file) is not a heading; it would swallow later lines.
    if (/[\r\u2028\u2029]/.test(content)) continue;
    // CommonMark closing sequence: a trailing `#` run alone or after whitespace (`# C#` keeps it).
    // Scanned by hand: a `$`-anchored regex backtracks quadratically on long whitespace.
    let runStart = content.length;
    while (runStart > 0 && content[runStart - 1] === "#") runStart--;
    const isClosing = runStart === 0 || /\s/.test(content[runStart - 1]);
    const text = (isClosing ? content.slice(0, runStart) : content).trim();
    headings.push({ level: m[1].length, text, line: i });
  }

  return headings;
}
