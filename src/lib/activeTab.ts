/** Scroll the tab strip to the tab in front, when it is out of sight. */
export function showActiveTab() {
  document
    .querySelector(".tab-item[data-active]")
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
