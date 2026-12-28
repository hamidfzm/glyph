import type { ReactNode } from "react";
import { PluginIcon } from "@/components/plugins/PluginIcon";
import { usePlatform } from "@/hooks/usePlatform";
import { acceleratorKeys } from "@/lib/accelerator";
import type { RankedCommand } from "@/lib/commands";

interface CommandPaletteItemProps {
  row: RankedCommand;
  selected: boolean;
  onActivate: () => void;
  onHover: () => void;
}

// A single result row in the command palette: optional leading icon, title
// (with fuzzy-match highlights), optional subtitle, and the shortcut's keys.
export function CommandPaletteItem({
  row,
  selected,
  onActivate,
  onHover,
}: CommandPaletteItemProps) {
  const { icon: Icon, iconSvg, subtitle } = row.command;
  // The palette's hints read "Cmd/Ctrl+O"; the key drawn is this platform's own.
  const shortcut = row.command.shortcut?.replace("Cmd/Ctrl", "CmdOrCtrl");
  const platform = usePlatform();
  return (
    <button
      type="button"
      onClick={onActivate}
      onMouseEnter={onHover}
      onFocus={onHover}
      className="command-palette-item"
      data-selected={selected ? "true" : undefined}
      // The visible input keeps focus while arrow keys drive selection — items
      // are pointer-actionable but never the keyboard's focus target.
      tabIndex={-1}
    >
      {/* Slot renders even without an icon so titles line up across rows. */}
      <span className="command-palette-icon">
        {Icon && <Icon />}
        {iconSvg && <PluginIcon svg={iconSvg} />}
      </span>
      <span className="command-palette-title">
        <bdi>{renderHighlight(row.command.title, row.matches)}</bdi>
      </span>
      {/* Isolated: a path keeps its own direction inside a right-to-left row. */}
      {subtitle && <bdi className="command-palette-subtitle">{subtitle}</bdi>}
      {shortcut && (
        <span className="command-palette-shortcut">
          {acceleratorKeys(shortcut, platform).map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
        </span>
      )}
    </button>
  );
}

function renderHighlight(text: string, indices: readonly number[]): ReactNode {
  if (indices.length === 0) return text;
  const set = new Set(indices);
  // Group runs of matched / unmatched chars so each React key is anchored at
  // the run's starting index — stable across re-renders of the same string.
  const runs: Array<{ text: string; matched: boolean; start: number }> = [];
  let i = 0;
  for (const ch of text) {
    const matched = set.has(i);
    const last = runs[runs.length - 1];
    if (last && last.matched === matched) {
      last.text += ch;
    } else {
      runs.push({ text: ch, matched, start: i });
    }
    i++;
  }
  return runs.map((run) =>
    run.matched ? (
      <mark key={`m:${run.start}`} className="command-palette-mark">
        {run.text}
      </mark>
    ) : (
      <span key={`t:${run.start}`}>{run.text}</span>
    ),
  );
}
