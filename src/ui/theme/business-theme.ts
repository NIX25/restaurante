import { z } from 'zod';
import {
  AA_LARGE_TEXT,
  AA_NORMAL_TEXT,
  HEX_COLOR,
  THEME_COLOR_KEYS,
  THEME_COLOR_RULES,
  basePalette,
  contrastRatio,
  type ThemeColorKey,
} from '@/contract';

/** Ruta del mismo origen: empieza con una sola `/`, sin `:` (nada de `javascript:` ni `data:`) ni `..`. */
const LOGO_PATH = /^\/(?!\/)[A-Za-z0-9._~/-]{0,199}$/;

const hexSchema = z.string().regex(HEX_COLOR);
const logoSchema = z
  .string()
  .regex(LOGO_PATH)
  .refine((path) => !path.split('/').includes('..'));

/** Colores de base que un negocio puede cambiar (además del acento): fondo, tinta y grises. */
const BASE_VARS = {
  paper: '--color-paper',
  sand: '--color-sand',
  ink: '--color-ink',
  inkSoft: '--color-ink-soft',
  bark: '--color-bark',
} as const;
type BaseKey = keyof typeof BASE_VARS;
export type BusinessColorKey = BaseKey | ThemeColorKey;

/**
 * Pares de letras permitidos: cada negocio elige uno, nunca una fuente cualquiera (misma app para
 * todos, decisión del plan de cosméticos). `brand` es para títulos de marca y el login.
 */
export const FONT_PAIRS = {
  menu: {
    display: "'Fraunces', Georgia, serif",
    body: "'Nunito Sans', system-ui, sans-serif",
    brand: "'Fraunces', Georgia, serif",
  },
  script: {
    display: "'Montserrat', system-ui, sans-serif",
    body: "'Montserrat', system-ui, sans-serif",
    brand: "'Great Vibes', cursive",
  },
} as const;
export type FontPairId = keyof typeof FONT_PAIRS;

export interface ResolvedTheme {
  colors: Partial<Record<BusinessColorKey, string>>;
  logo: string | null;
  fonts: FontPairId;
}

function pick(raw: unknown, key: string): unknown {
  return typeof raw === 'object' && raw !== null
    ? (raw as Record<string, unknown>)[key]
    : undefined;
}

const hex = (raw: unknown, key: string): string | null => {
  const parsed = hexSchema.safeParse(pick(raw, key));
  return parsed.success ? parsed.data : null;
};

/** Fondo y tinta van juntos: si no se leen entre sí (4.5:1), se descartan los dos. */
function resolveBase(raw: unknown): Partial<Record<BaseKey, string>> {
  const out: Partial<Record<BaseKey, string>> = {};
  let paper = hex(raw, 'paper') ?? basePalette.paper;
  let ink = hex(raw, 'ink') ?? basePalette.ink;
  if (contrastRatio(ink, paper) < AA_NORMAL_TEXT) {
    paper = basePalette.paper;
    ink = basePalette.ink;
  } else {
    if (hex(raw, 'paper')) out.paper = paper;
    if (hex(raw, 'ink')) out.ink = ink;
  }
  const inkSoft = hex(raw, 'inkSoft');
  if (inkSoft && contrastRatio(inkSoft, paper) >= AA_NORMAL_TEXT) out.inkSoft = inkSoft;
  const sand = hex(raw, 'sand');
  if (sand && contrastRatio(ink, sand) >= AA_NORMAL_TEXT) out.sand = sand;
  // Bordes y filetes: 3:1 basta para lo que no es texto (WCAG 1.4.11).
  const bark = hex(raw, 'bark');
  if (bark && contrastRatio(bark, paper) >= AA_LARGE_TEXT) out.bark = bark;
  return out;
}

/**
 * Lista blanca del `theme` de cada negocio. Cada color se valida contra lo que se lee con él: el
 * acento contra el fondo del negocio, los tonos suaves contra su tinta. Lo inválido o sin contraste
 * AA se descarta y queda el de la paleta base.
 */
export function resolveBusinessTheme(raw: unknown): ResolvedTheme {
  const base = resolveBase(raw);
  const paper = base.paper ?? basePalette.paper;
  const ink = base.ink ?? basePalette.ink;
  const colors: ResolvedTheme['colors'] = { ...base };
  for (const key of THEME_COLOR_KEYS) {
    const value = hex(raw, key);
    const against = key === 'accent' ? paper : ink;
    if (value && contrastRatio(value, against) >= AA_NORMAL_TEXT) colors[key] = value;
  }
  const fontsRaw = pick(raw, 'fonts');
  const fonts: FontPairId =
    typeof fontsRaw === 'string' && Object.hasOwn(FONT_PAIRS, fontsRaw)
      ? (fontsRaw as FontPairId)
      : 'menu';
  const logo = logoSchema.safeParse(pick(raw, 'logo'));
  return { colors, logo: logo.success ? logo.data : null, fonts };
}

const CSS_VARS: Record<BusinessColorKey, string> = {
  ...BASE_VARS,
  ...(Object.fromEntries(THEME_COLOR_KEYS.map((k) => [k, THEME_COLOR_RULES[k].cssVar])) as Record<
    ThemeColorKey,
    string
  >),
};

/** Escribe colores y letras aceptados en `:root`; lo demás vuelve al valor de tokens.css. */
export function applyBusinessTheme(
  raw: unknown,
  root: HTMLElement = document.documentElement,
): ResolvedTheme {
  const theme = resolveBusinessTheme(raw);
  for (const [key, cssVar] of Object.entries(CSS_VARS) as [BusinessColorKey, string][]) {
    const value = theme.colors[key];
    if (value) root.style.setProperty(cssVar, value);
    else root.style.removeProperty(cssVar);
  }
  const pair = FONT_PAIRS[theme.fonts];
  if (theme.fonts === 'menu') {
    for (const v of ['--font-display', '--font-body', '--font-brand']) root.style.removeProperty(v);
    delete root.dataset['fonts'];
  } else {
    root.style.setProperty('--font-display', pair.display);
    root.style.setProperty('--font-body', pair.body);
    root.style.setProperty('--font-brand', pair.brand);
    root.dataset['fonts'] = theme.fonts;
  }
  return theme;
}
