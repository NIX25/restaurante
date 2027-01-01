import { z } from 'zod';
import {
  AA_NORMAL_TEXT,
  HEX_COLOR,
  THEME_COLOR_KEYS,
  THEME_COLOR_RULES,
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

export interface ResolvedTheme {
  colors: Partial<Record<ThemeColorKey, string>>;
  logo: string | null;
}

function pick(raw: unknown, key: string): unknown {
  return typeof raw === 'object' && raw !== null
    ? (raw as Record<string, unknown>)[key]
    : undefined;
}

/**
 * Lista blanca del `theme` de la BD de control (plan 04 §1). Cada valor se valida por separado:
 * uno invalido o sin contraste AA se descarta y queda el de la paleta base.
 */
export function resolveBusinessTheme(raw: unknown): ResolvedTheme {
  const colors: ResolvedTheme['colors'] = {};
  for (const key of THEME_COLOR_KEYS) {
    const parsed = hexSchema.safeParse(pick(raw, key));
    if (
      parsed.success &&
      contrastRatio(parsed.data, THEME_COLOR_RULES[key].against) >= AA_NORMAL_TEXT
    ) {
      colors[key] = parsed.data;
    }
  }
  const logo = logoSchema.safeParse(pick(raw, 'logo'));
  return { colors, logo: logo.success ? logo.data : null };
}

/** Escribe los colores aceptados en `:root`; los demas vuelven al valor de tokens.css. */
export function applyBusinessTheme(
  raw: unknown,
  root: HTMLElement = document.documentElement,
): ResolvedTheme {
  const theme = resolveBusinessTheme(raw);
  for (const key of THEME_COLOR_KEYS) {
    const value = theme.colors[key];
    if (value) root.style.setProperty(THEME_COLOR_RULES[key].cssVar, value);
    else root.style.removeProperty(THEME_COLOR_RULES[key].cssVar);
  }
  return theme;
}
