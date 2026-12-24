import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** The colors as the site uses them, read from styles/tokens.css. */
function readTokens(selector: string): Record<string, string> {
  const css = readFileSync(path.resolve(__dirname, "../styles/tokens.css"), "utf8");
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
}

const LIGHT = readTokens(":root");
const THEMES = { light: LIGHT, dark: { ...LIGHT, ...readTokens(".dark") } };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio. */
function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const TEXT = 4.5;
const SHAPE = 3;
const ALL = ["bg", "surface", "surface-2"];

/** Every pair the pages use: what is drawn, on what, and how much contrast it needs. */
const PAIRS: [front: string, backs: string[], minimum: number][] = [
  ["text", [...ALL, "border"], TEXT], // border is the color of a pressed button
  ["text-muted", ALL, TEXT],
  ["accent-text", ["bg", "surface"], TEXT],
  ["danger", ["bg", "surface"], TEXT],
  ["accent-fg", ["accent"], TEXT],
  ["accent", ALL, SHAPE], // focus and the mark of the step that waits
  ["control-border", ["bg", "surface"], SHAPE],
  ["success", ["bg", "surface"], SHAPE],
  ["danger", ["bg", "surface"], SHAPE],
];

describe.each(Object.entries(THEMES))("contrast in the %s theme (WCAG AA)", (_, tokens) => {
  it.each(PAIRS.flatMap(([front, backs, minimum]) => backs.map((back) => [front, back, minimum] as const)))("%s on %s is at least %d", (front, back, minimum) => {
    expect(contrast(tokens[front], tokens[back])).toBeGreaterThanOrEqual(minimum);
  });
});

it("the values are the ones of docs/DESIGN.md", () => {
  const design = readFileSync(path.resolve(__dirname, "../../docs/DESIGN.md"), "utf8");
  const rows = [...design.matchAll(/^\| `--([\w-]+)` \| `(#\w{6})` \| `(#\w{6})` \|/gm)];
  expect(rows).toHaveLength(12);
  for (const [, name, dark, light] of rows) {
    expect(THEMES.dark[name], `${name}, dark`).toBe(dark);
    expect(THEMES.light[name], `${name}, light`).toBe(light);
  }
});
