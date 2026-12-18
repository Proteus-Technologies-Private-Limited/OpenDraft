/**
 * A colour's everyday name ("Blue", "Orange"), so a colour that marks
 * something on screen can also be said and read as a word (WCAG 1.4.1).
 * The nearest of a small set of basic names, by hue, lightness and saturation:
 * enough to tell the app's swatches and a writer's picks apart, without
 * pretending to name every shade.
 */
import { t } from '../i18n';

export type BasicColor =
  | 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'indigo' | 'violet' | 'pink'
  | 'brown' | 'grey' | 'black' | 'white';

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const v = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as [number, number, number];
}

/** The basic colour a hex value is closest to, or null when it is not a colour. */
export function basicColor(hex: string | null | undefined): BasicColor | null {
  const rgb = hex ? parseHex(hex) : null;
  if (!rgb) return null;
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (l < 0.12) return 'black';
  if (l > 0.93) return 'white';
  if (s < 0.2) return l < 0.15 ? 'black' : l > 0.9 ? 'white' : 'grey';
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 345) return l > 0.7 ? 'pink' : 'red';
  if (h < 45) return l < 0.4 ? 'brown' : 'orange';
  if (h < 70) return l < 0.35 ? 'brown' : 'yellow';
  if (h < 168) return 'green';
  if (h < 195) return 'teal';
  if (h < 235) return 'blue';
  if (h < 255) return 'indigo';
  if (h < 290) return 'violet';
  return 'pink';
}

/** The translated name of a colour, or null when it is not one. */
export function colorName(hex: string | null | undefined): string | null {
  const basic = basicColor(hex);
  return basic ? t(`a11y:colors.${basic}`) : null;
}
