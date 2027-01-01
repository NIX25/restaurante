import { AA_NORMAL_TEXT, HEX_COLOR, contrastRatio } from './contrast';
import { basePalette } from './palette';

/** Colors a business can change, each with the background or text it must read against (AA). */
export const THEME_COLOR_RULES = {
  // Text and links on `paper`, and `paper` text on accent buttons.
  accent: { cssVar: '--color-accent', against: basePalette.paper },
  // Backgrounds only, with `ink` text on top.
  accentSoft: { cssVar: '--color-accent-soft', against: basePalette.ink },
  accentWash: { cssVar: '--color-accent-wash', against: basePalette.ink },
} as const;

export type ThemeColorKey = keyof typeof THEME_COLOR_RULES;
export type ThemeColors = Record<ThemeColorKey, string>;

export const THEME_COLOR_KEYS = Object.keys(THEME_COLOR_RULES) as ThemeColorKey[];

/** Lightness of the derived tints, as in the base palette (#9A4A28 → #E8A57E, #F0B48C). */
const SOFT_LIGHTNESS = 0.7;
const WASH_LIGHTNESS = 0.76;
const TINT_SATURATION = { min: 0.35, max: 0.8, boost: 1.2 } as const;
const LIGHTNESS_STEP = 0.01;

type Hsl = { h: number; s: number; l: number };

function toHsl(hex: string): Hsl {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff].map((c) => c / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function toHex({ h, s, l }: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const sector = Math.floor(h / 60) % 6;
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][sector] as [number, number, number];
  const hex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();
}

/** A light tint of the accent's hue that keeps `ink` text readable (raises lightness if needed). */
function tint(accent: string, lightness: number, against: string): string {
  const { h, s } = toHsl(accent);
  const saturation =
    s === 0
      ? 0
      : Math.min(TINT_SATURATION.max, Math.max(TINT_SATURATION.min, s * TINT_SATURATION.boost));
  let l = lightness;
  let color = toHex({ h, s: saturation, l });
  while (contrastRatio(color, against) < AA_NORMAL_TEXT && l < 1) {
    l = Math.min(1, l + LIGHTNESS_STEP);
    color = toHex({ h, s: saturation, l });
  }
  return color;
}

export type ThemeProblem = Readonly<{ key: ThemeColorKey; reason: 'invalid' | 'low_contrast' }>;

export type PaletteResult =
  | Readonly<{ ok: true; colors: ThemeColors }>
  | Readonly<{ ok: false; problems: readonly ThemeProblem[] }>;

/**
 * The business palette from its accent: the two light tints are derived unless given. Every color
 * is checked against what it is read with; nothing below AA is ever saved.
 */
export function derivePalette(input: {
  accent: string;
  accentSoft?: string | undefined;
  accentWash?: string | undefined;
}): PaletteResult {
  if (!HEX_COLOR.test(input.accent)) {
    return { ok: false, problems: [{ key: 'accent', reason: 'invalid' }] };
  }
  const accent = input.accent.toUpperCase();
  const colors: ThemeColors = {
    accent,
    accentSoft:
      input.accentSoft?.toUpperCase() ??
      tint(accent, SOFT_LIGHTNESS, THEME_COLOR_RULES.accentSoft.against),
    accentWash:
      input.accentWash?.toUpperCase() ??
      tint(accent, WASH_LIGHTNESS, THEME_COLOR_RULES.accentWash.against),
  };
  const problems = THEME_COLOR_KEYS.flatMap((key): ThemeProblem[] => {
    if (!HEX_COLOR.test(colors[key])) return [{ key, reason: 'invalid' }];
    return contrastRatio(colors[key], THEME_COLOR_RULES[key].against) < AA_NORMAL_TEXT
      ? [{ key, reason: 'low_contrast' }]
      : [];
  });
  return problems.length > 0 ? { ok: false, problems } : { ok: true, colors };
}
