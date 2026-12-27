import {
  CANVAS_EXTENSIONS,
  D2_EXTENSIONS,
  hasExtension,
  NOTEBOOK_EXTENSIONS,
  USER_FILE_EXTENSIONS,
} from "@/lib/extensionConfig";
import type { Disposer } from "./disposer";
import { createRegistry } from "./registry";
import type { FileTypeContribution } from "./types";

// Module-level, like the dictionary sources: the open gate and the document
// pipeline are plain modules with no route to the plugins context.
export const fileTypes = createRegistry<FileTypeContribution>();

// Types the app always opens but leaves to a plugin to render: with that
// plugin off, the file shows its source.
export const DELEGATED_EXTENSIONS: readonly string[] = [
  ...D2_EXTENSIONS,
  ...NOTEBOOK_EXTENSIONS,
  ...CANVAS_EXTENSIONS,
];

// Markdown, images, and media have their own viewers; a plugin
// claiming one would turn every such file into a code block.
export const BUILT_IN_EXTENSIONS: ReadonlySet<string> = new Set(
  USER_FILE_EXTENSIONS.filter((ext) => !DELEGATED_EXTENSIONS.includes(ext)),
);

// The language becomes a fence info string, so anything beyond a plain word
// (a newline, a backtick) would let a plugin inject markdown around the file.
// It must also survive the renderer lookup's `language-([\w-]+)` class match.
const LANGUAGE = /^[\w-]+$/;
const EXTENSION = /^[a-z0-9]+$/;

/** An extension as a plugin may write it (`.D2`), in the form paths are matched against. */
export function normalizeExtension(ext: string): string {
  return String(ext).replace(/^\./, "").toLowerCase();
}

/**
 * Add a plugin file type; extensions are matched without the dot, ignoring
 * case. Throws on a malformed contribution or a built-in extension.
 */
export function registerFileType({ extensions, language }: FileTypeContribution): Disposer {
  if (typeof language !== "string" || !LANGUAGE.test(language)) {
    throw new Error(`file type language must be a plain word, got ${JSON.stringify(language)}`);
  }
  if (!Array.isArray(extensions) || extensions.length === 0) {
    throw new Error("file type extensions must be a non-empty array");
  }
  const normalized = extensions.map(normalizeExtension);
  for (const ext of normalized) {
    if (!EXTENSION.test(ext)) throw new Error(`invalid file type extension "${ext}"`);
    if (BUILT_IN_EXTENSIONS.has(ext)) {
      throw new Error(`".${ext}" files are built in and cannot be claimed by a plugin`);
    }
  }
  return fileTypes.register({ extensions: normalized, language });
}

/** Every registered extension once, as the open dialog and the file tree ask for them. */
export function registeredExtensions(): string[] {
  return [...new Set(fileTypes.list().flatMap((type) => type.extensions))];
}

/**
 * Run `read` again until no file type registered or went away while it ran,
 * so what it returns reflects the types registered when it settles.
 */
export async function readWithSettledFileTypes<T>(read: () => Promise<T>): Promise<T> {
  let registered: readonly FileTypeContribution[];
  let result: T;
  do {
    registered = fileTypes.list();
    result = await read();
  } while (fileTypes.list() !== registered);
  return result;
}

/** The file type registered for `path`; the earliest registration wins. */
export function fileTypeFor(
  path: string,
  registered: readonly FileTypeContribution[] = fileTypes.list(),
): FileTypeContribution | undefined {
  return registered.find((type) => hasExtension(path, type.extensions));
}
