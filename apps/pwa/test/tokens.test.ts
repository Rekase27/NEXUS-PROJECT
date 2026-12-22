// Every colour pair the components use, in both themes, against WCAG AA:
// 4.5 to 1 for text, 3 to 1 for the edge of a control (Gate 3a plan F5).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../src/tokens.css', import.meta.url)), 'utf8');
const block = (start: string) => {
  const from = css.indexOf(start);
  const body = css.slice(from, css.indexOf('}', from));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]),
  ) as Record<string, string>;
};
const themes = { light: block(':root {'), dark: block(":root[data-theme='dark']") };

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const SURFACES = ['canvas', 'surface', 'elevated'];
const TEXT = [
  'text',
  'text-secondary',
  'primary-text',
  'success-text',
  'warning-text',
  'error-text',
];
const PAIRS: [string, string, number][] = [
  ...TEXT.flatMap((t) => SURFACES.map((s): [string, string, number] => [t, s, 4.5])),
  ...['primary', 'primary-pressed'].map((f): [string, string, number] => ['on-primary', f, 4.5]),
  ...['danger', 'danger-pressed'].map((f): [string, string, number] => ['on-danger', f, 4.5]),
  ...SURFACES.map((s): [string, string, number] => ['control', s, 3]),
];

describe('design tokens', () => {
  for (const [name, theme] of Object.entries(themes))
    it(`${name}: every pair meets its contrast minimum`, () => {
      const failures = PAIRS.map(([fg, bg, min]) => {
        const [a, b] = [theme[fg], theme[bg]];
        if (!a || !b) return `${fg} or ${bg} is missing`;
        const c = contrast(a, b);
        return c < min ? `${fg} on ${bg}: ${c.toFixed(2)}, needs ${min}` : '';
      }).filter(Boolean);
      expect(failures).toEqual([]);
    });

  it('the two themes define the same colours', () => {
    expect(Object.keys(themes.dark).sort()).toEqual(Object.keys(themes.light).sort());
  });

  it('components name tokens, never a colour of their own', () => {
    for (const file of ['base.css', 'shell.css', 'ui/ui.css', 'workflows/workflows.css']) {
      const text = readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf8');
      expect(text.match(/#[0-9a-f]{3,8}\b(?=[^{]*;)|\b(rgb|hsl)a?\(/gi) ?? []).toEqual([]);
    }
  });
});
