// Names whose usual spelling is not the fence tag with a capital letter.
const NAMES: Record<string, string> = {
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JSX",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  py: "Python",
  rb: "Ruby",
  rs: "Rust",
  sh: "Shell",
  cpp: "C++",
  cs: "C#",
  csharp: "C#",
  md: "Markdown",
  yml: "YAML",
  plaintext: "Text",
  objectivec: "Objective-C",
  graphql: "GraphQL",
  latex: "LaTeX",
  powershell: "PowerShell",
};

const ACRONYMS = new Set(["css", "html", "json", "sql", "xml", "yaml", "toml", "php", "ini", "d2"]);

/** The fence tag in a code element's class: `language-go` gives `go`. */
export function fenceLanguage(className: string | undefined): string | undefined {
  return /\blanguage-([\w-]+)\b/.exec(className ?? "")?.[1];
}

/** The name shown on a code block for its fence tag: `go` reads "Go", `json` reads "JSON". */
export function codeLanguageLabel(tag: string): string {
  const key = tag.toLowerCase();
  // An own key only: the tag comes from a document, and `constructor` is a tag too.
  if (Object.hasOwn(NAMES, key)) return NAMES[key];
  if (ACRONYMS.has(key)) return key.toUpperCase();
  return key.charAt(0).toUpperCase() + key.slice(1);
}
