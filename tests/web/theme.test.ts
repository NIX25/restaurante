/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBusinessTheme } from '../../src/ui/theme/business-theme';
import { AA_LARGE_TEXT, AA_NORMAL_TEXT, basePalette as p, contrastRatio } from '@/contract';

const tokensCss = readFileSync(join(process.cwd(), 'src/ui/tokens.css'), 'utf8');
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

describe('basePalette', () => {
  it('matches the hex values in tokens.css', () => {
    for (const [key, hex] of Object.entries(p)) {
      const match = tokensCss.match(new RegExp(`--color-${kebab(key)}:\\s*(#[0-9a-fA-F]{6});`));
      expect(match?.[1]?.toLowerCase(), key).toBe(hex.toLowerCase());
    }
  });
});

describe('contrastRatio', () => {
  it('gives 21 for black on white and 1 for equal colors', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio(p.paper, p.paper)).toBe(1);
  });

  it('rejects anything that is not #RRGGBB', () => {
    expect(() => contrastRatio('red', p.paper)).toThrow(RangeError);
    expect(() => contrastRatio('#fff', p.paper)).toThrow(RangeError);
  });

  // Pares obligatorios del plan 04 §1 (WCAG 2.1 AA).
  const textPairs: [string, string, string, string][] = [
    ['ink', p.ink, 'paper', p.paper],
    ['ink-soft', p.inkSoft, 'paper', p.paper],
    ['accent', p.accent, 'paper', p.paper],
    ['ok', p.ok, 'paper', p.paper],
    ['danger', p.danger, 'paper', p.paper],
    ['ink', p.ink, 'sand', p.sand],
    ['ink-soft', p.inkSoft, 'sand', p.sand],
    ['danger', p.danger, 'sand', p.sand],
    ['paper', p.paper, 'accent', p.accent],
    ['paper', p.paper, 'ok', p.ok],
    ['paper', p.paper, 'danger', p.danger],
    ['paper', p.paper, 'bark', p.bark],
    ['paper', p.paper, 'ink', p.ink],
    ['ink', p.ink, 'accent-soft', p.accentSoft],
    ['ink', p.ink, 'accent-wash', p.accentWash],
    ['accent-soft', p.accentSoft, 'ink', p.ink],
  ];

  it.each(textPairs)('%s on %s passes AA for normal text', (_f, fg, _b, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
  });

  // accent (4.49) y ok (4.18) sobre sand no llegan a 4.5: en sand solo texto grande (decisions/0020).
  it('accent and ok on sand reach AA only for large text', () => {
    for (const fg of [p.accent, p.ok]) {
      expect(contrastRatio(fg, p.sand)).toBeGreaterThanOrEqual(AA_LARGE_TEXT);
      expect(contrastRatio(fg, p.sand)).toBeLessThan(AA_NORMAL_TEXT);
    }
  });

  it('bark borders stand out from paper (non-text 3:1)', () => {
    expect(contrastRatio(p.bark, p.paper)).toBeGreaterThanOrEqual(AA_LARGE_TEXT);
  });
});

describe('resolveBusinessTheme', () => {
  it('returns the defaults for an empty or malformed theme', () => {
    for (const raw of [{}, null, undefined, 'x', 42, []]) {
      expect(resolveBusinessTheme(raw)).toEqual({ colors: {}, logo: null, fonts: 'menu' });
    }
  });

  it('keeps valid colors that pass AA and a same-origin logo', () => {
    expect(
      resolveBusinessTheme({
        accent: '#9A4A28',
        accentSoft: '#E8A57E',
        accentWash: '#F0B48C',
        logo: '/brand/dlg/logo.png',
      }),
    ).toEqual({
      colors: { accent: '#9A4A28', accentSoft: '#E8A57E', accentWash: '#F0B48C' },
      logo: '/brand/dlg/logo.png',
      fonts: 'menu',
    });
  });

  it('drops colors without AA contrast, one by one', () => {
    // Acento claro: ilegible sobre paper. Fondo oscuro: ink encima no se lee.
    expect(resolveBusinessTheme({ accent: '#F0C0A0', accentSoft: '#3A2A20' }).colors).toEqual({});
    expect(resolveBusinessTheme({ accent: '#F0C0A0', accentWash: '#F0B48C' }).colors).toEqual({
      accentWash: '#F0B48C',
    });
  });

  it('drops colors that are not #RRGGBB (no CSS injection)', () => {
    for (const accent of ['red', '#9A4A28;color:red', 'url(x)', '#9A4A2', 'var(--x)', 9]) {
      expect(resolveBusinessTheme({ accent }).colors).toEqual({});
    }
  });

  it.each([
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'http://evil.example/logo.png',
    'https://evil.example/logo.png',
    '//evil.example/logo.png',
    '/\\evil.example',
    'brand/logo.png',
    '/brand/../../etc/passwd',
    '/brand/logo.png?x=1',
    `/${'a'.repeat(200)}`,
  ])('rejects the dangerous or foreign logo %s', (logo) => {
    expect(resolveBusinessTheme({ logo }).logo).toBeNull();
  });

  it('ignores keys outside the whitelist', () => {
    expect(resolveBusinessTheme({ fontFamily: 'Comic Sans', css: 'body{}' })).toEqual({
      colors: {},
      logo: null,
      fonts: 'menu',
    });
  });

  it('Mala MAKEUP: fondo blanco, tinta negra, carmín y par caligrafía', () => {
    const theme = resolveBusinessTheme({
      paper: '#FFFFFF',
      ink: '#111111',
      inkSoft: '#5E5758',
      sand: '#F7E6E7',
      bark: '#111111',
      accent: '#B3121D',
      accentSoft: '#F7E6E7',
      accentWash: '#FBEFF0',
      fonts: 'script',
    });
    expect(theme.fonts).toBe('script');
    expect(theme.colors).toMatchObject({ paper: '#FFFFFF', ink: '#111111', accent: '#B3121D' });
  });

  it('fondo y tinta que no se leen entre sí se descartan juntos', () => {
    expect(resolveBusinessTheme({ paper: '#FFFFFF', ink: '#EEEEEE' }).colors).toEqual({});
  });

  it('solo pares de letras de la lista', () => {
    expect(resolveBusinessTheme({ fonts: 'comic' }).fonts).toBe('menu');
    expect(resolveBusinessTheme({ fonts: 'constructor' }).fonts).toBe('menu');
  });
});
