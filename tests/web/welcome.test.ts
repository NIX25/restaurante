import { describe, expect, it } from 'vitest';
import { entryHint, firstName, greeting } from '../../src/screens/home/welcome';

describe('greeting', () => {
  it('follows the hour, and the night lasts until 6 for late closings', () => {
    expect([6, 11].map(greeting)).toEqual(['Buenos días', 'Buenos días']);
    expect([12, 18].map(greeting)).toEqual(['Buenas tardes', 'Buenas tardes']);
    expect([19, 23, 0, 5].map(greeting)).toEqual(Array(4).fill('Buenas noches'));
  });
});

describe('firstName', () => {
  it('keeps only the first name and survives extra spaces', () => {
    expect(firstName('  Ana María  López ')).toBe('Ana');
    expect(firstName('')).toBe('');
  });
});

describe('entryHint', () => {
  it('describes known tabs and leaves new ones without a phrase', () => {
    expect(entryHint('/mesas')).toMatch(/mesas/);
    expect(entryHint('/billar')).toBeNull();
  });
});
