// Whether the user last pressed a key rather than a pointer. What a key starts
// is there at once instead of moving in: see docs/motion.md.
let lastWasKey = false;

window.addEventListener("keydown", () => (lastWasKey = true), true);
window.addEventListener("pointerdown", () => (lastWasKey = false), true);

export function startedFromKeyboard(): boolean {
  return lastWasKey;
}
