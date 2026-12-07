import { movedPath } from "@/lib/paths";
import type { Relink, RelinkedFile } from "@/lib/vault";

/**
 * The files the move of `from` left with more broken links than its preview
 * listed for them, as a save made in between can.
 */
export function unlistedStranded(preview: Relink, done: Relink, from: string): RelinkedFile[] {
  const listed = new Map(
    preview.stranded.map((file) => [movedPath(file.path, from, done.newPath), file.links]),
  );
  return done.stranded.filter((file) => file.links > (listed.get(file.path) ?? 0));
}
