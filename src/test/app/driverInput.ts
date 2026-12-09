export const USAGE = `node src/test/app/drive.ts <command>
  start [file ...]     launch Glyph opening these files (fresh profile, hidden display)
  click <css>          click the first element matching the selector
  type <css> <text>    type text into an element
  keys <combo>         press keys, e.g. Control+k, Shift+Tab, Escape
  text [css]           print an element's visible text (default: body)
  eval <js>            run a function body in the window and print what it returns
  shot <file.png>      screenshot the window
  stop                 quit the app and the driver, or clear what an interrupted start left`;

// How many arguments each command takes: [fewest, most].
const ARITY: Record<string, [number, number]> = {
  start: [0, Number.POSITIVE_INFINITY],
  click: [1, 1],
  type: [2, 2],
  keys: [1, 1],
  text: [0, 1],
  eval: [1, 1],
  shot: [1, 1],
  stop: [0, 0],
};

/** Whether `command` is one the driver has, given `count` arguments it takes. */
export function acceptsArguments(command: string | undefined, count: number): boolean {
  if (!command || !Object.hasOwn(ARITY, command)) return false;
  const [fewest, most] = ARITY[command];
  return count >= fewest && count <= most;
}

// WebDriver's code points for the keys that are not a character.
const KEYS: Record<string, string> = {
  Control: "\uE009",
  Shift: "\uE008",
  Alt: "\uE00A",
  Meta: "\uE03D",
  Enter: "\uE007",
  Escape: "\uE00C",
  Tab: "\uE004",
  Backspace: "\uE003",
  Delete: "\uE017",
  Space: "\uE00D",
  ArrowUp: "\uE013",
  ArrowDown: "\uE015",
  ArrowLeft: "\uE012",
  ArrowRight: "\uE014",
  Home: "\uE011",
  End: "\uE010",
  PageUp: "\uE00E",
  PageDown: "\uE00F",
};

/** The WebDriver key values of a combo such as `Control+k`. */
export function keyValues(combo: string): string[] {
  return combo.split("+").map((name) => {
    if (name.length === 1) return name;
    if (Object.hasOwn(KEYS, name)) return KEYS[name];
    throw new Error(`Unknown key "${name}"; use one character or ${Object.keys(KEYS).join(", ")}.`);
  });
}
