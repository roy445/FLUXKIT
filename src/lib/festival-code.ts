// Timed mystery-code easter egg (festival decorations) — same behaviour
// as WEIYUEN.DEV: a short developer one-liner pops out at the top of the
// page every so often, stays a few seconds, then fades away. English only,
// no Chinese characters anywhere. Tune the constants here if the owner
// wants it more/less frequent; set FIRST_DELAY_MS to 0 to show one
// immediately on load.
import type { FestivalThemeKey } from "./festival";

export const CODE_SNIPPETS: Record<"christmas" | "halloween", string[]> = {
  christmas: [
    "const snow = await fetch('winter');",
    'git commit -m "merry christmas"',
    "// TODO: ship it before midnight",
    "npm run believe",
    "const gift = await wrap(idea);",
  ],
  halloween: [
    "const boo = true;",
    "// TODO: exorcise the bugs",
    'git commit -m "spooky deploy"',
    "npm run trick-or-treat",
    "const spell = await cast('launch');",
  ],
};

// First appearance: soon after load so visitors actually notice it once.
export const FIRST_DELAY_MS = 9000;
// Between appearances: 25–40 s (randomised per cycle).
export const MIN_INTERVAL_MS = 25000;
export const MAX_INTERVAL_MS = 40000;
// How long one line stays visible: 4–6 s (randomised per appearance).
export const MIN_VISIBLE_MS = 4000;
export const MAX_VISIBLE_MS = 6000;

export function randomInRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function snippetsFor(theme: FestivalThemeKey): string[] {
  return theme === "halloween" ? CODE_SNIPPETS.halloween : CODE_SNIPPETS.christmas;
}
