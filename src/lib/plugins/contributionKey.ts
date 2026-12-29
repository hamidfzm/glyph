/** Names a contribution across plugins: an id is only unique within its own plugin. */
export function contributionKey(entry: { pluginId: string; id: string }): string {
  return `${entry.pluginId}/${entry.id}`;
}

/** A contribution's `title()` runs while the app draws its own UI, so a throw stops here. */
export function contributionTitle(entry: {
  pluginId: string;
  id: string;
  title: () => string;
}): string {
  try {
    return String(entry.title());
  } catch (err) {
    console.error(`Plugin contribution ${contributionKey(entry)} threw in title():`, err);
    return entry.id;
  }
}
