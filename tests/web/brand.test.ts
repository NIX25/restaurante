import { describe, expect, it } from 'vitest';
import { readBrand, rememberBrand } from '../../src/boot/brand';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

const ENV = { VITE_BRAND_NAME: 'Donde los Grillos', VITE_BRAND_LOGO: '/brand/dlg/logo.png' };

describe('marca del login', () => {
  it('la primera vez usa la marca configurada', () => {
    expect(readBrand(memoryStorage(), ENV)).toEqual({
      name: 'Donde los Grillos',
      logo: '/brand/dlg/logo.png',
      theme: {},
    });
  });

  it('después recuerda el último negocio usado', () => {
    const storage = memoryStorage();
    rememberBrand({ name: 'Otro', theme: { logo: '/brand/otro.png', accent: '#9A4A28' } }, storage);
    expect(readBrand(storage, ENV)).toMatchObject({ name: 'Otro', logo: '/brand/otro.png' });
  });

  it('nunca pinta un logo de otro sitio aunque esté guardado', () => {
    const storage = memoryStorage({
      'restaurante.brand': JSON.stringify({
        name: 'X',
        theme: { logo: 'https://evil.example/x.png' },
      }),
    });
    expect(readBrand(storage, ENV)?.logo).toBeNull();
  });

  it('un dato dañado o sin marca configurada no rompe el login', () => {
    expect(readBrand(memoryStorage({ 'restaurante.brand': '{roto' }), ENV)?.name).toBe(
      'Donde los Grillos',
    );
    expect(readBrand(memoryStorage(), {})).toBeNull();
  });
});
