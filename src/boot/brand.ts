import { resolveBusinessTheme } from '@/ui';

// Antes de entrar no se sabe el negocio: el login muestra el último usado en este dispositivo o,
// la primera vez, la marca configurada (VITE_BRAND_NAME / VITE_BRAND_LOGO).

const KEY = 'restaurante.brand';

export interface Brand {
  name: string;
  /** Ruta validada del mismo origen (ver resolveBusinessTheme), o null: se muestra el nombre. */
  logo: string | null;
  theme: Readonly<Record<string, unknown>>;
}

/** Los archivos de public/ viven bajo BASE_URL (en GitHub Pages, /<repo>/). */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export function rememberBrand(
  brand: { name: string; theme: Readonly<Record<string, unknown>> },
  storage: Storage = localStorage,
): void {
  storage.setItem(KEY, JSON.stringify({ name: brand.name, theme: brand.theme }));
}

function fromEnv(env: Record<string, unknown>): Brand | null {
  const name = typeof env['VITE_BRAND_NAME'] === 'string' ? env['VITE_BRAND_NAME'].trim() : '';
  if (!name) return null;
  const theme = { logo: env['VITE_BRAND_LOGO'] };
  return { name, logo: resolveBusinessTheme(theme).logo, theme: {} };
}

/** Lo guardado se valida igual que el tema del servidor: nunca se pinta una URL ajena. */
export function readBrand(
  storage: Storage = localStorage,
  env: Record<string, unknown> = import.meta.env,
): Brand | null {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null') as {
      name?: unknown;
      theme?: unknown;
    } | null;
    if (saved && typeof saved.name === 'string' && saved.theme && typeof saved.theme === 'object') {
      const theme = saved.theme as Record<string, unknown>;
      return { name: saved.name.slice(0, 80), logo: resolveBusinessTheme(theme).logo, theme };
    }
  } catch {
    // Dato dañado: se ignora y se usa la marca configurada.
  }
  return fromEnv(env);
}
