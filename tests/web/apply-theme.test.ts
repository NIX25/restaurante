// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyBusinessTheme } from '../../src/ui/theme/business-theme';

describe('applyBusinessTheme', () => {
  it('writes accepted colors and removes previous ones that are now invalid', () => {
    const root = document.createElement('div');
    applyBusinessTheme({ accent: '#7A3A20', accentSoft: '#E8A57E' }, root);
    expect(root.style.getPropertyValue('--color-accent')).toBe('#7A3A20');
    expect(root.style.getPropertyValue('--color-accent-soft')).toBe('#E8A57E');

    const theme = applyBusinessTheme({ accent: 'red', logo: '/brand/x.png' }, root);
    expect(root.style.getPropertyValue('--color-accent')).toBe('');
    expect(root.style.getPropertyValue('--color-accent-soft')).toBe('');
    expect(theme.logo).toBe('/brand/x.png');
  });

  it('defaults to document.documentElement', () => {
    applyBusinessTheme({ accent: '#7A3A20' });
    expect(document.documentElement.style.getPropertyValue('--color-accent')).toBe('#7A3A20');
  });
});
