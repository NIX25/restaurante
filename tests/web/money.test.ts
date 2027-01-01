import { describe, expect, it } from 'vitest';
import { formatMoney } from '../../src/ui/format/money';

describe('formatMoney', () => {
  it('formats server amounts in quetzales', () => {
    expect(formatMoney('40.00', 'GTQ')).toBe('Q40.00');
    expect(formatMoney('0.00', 'GTQ')).toBe('Q0.00');
    expect(formatMoney('17.50', 'GTQ')).toBe('Q17.50');
    expect(formatMoney('1234.56', 'GTQ')).toBe('Q1,234.56');
  });

  it('keeps large amounts exact (no float rounding)', () => {
    expect(formatMoney('9999999999.99', 'GTQ')).toBe('Q9,999,999,999.99');
  });

  it('formats negatives (refunds, adjustments)', () => {
    expect(formatMoney('-2.00', 'GTQ')).toMatch(/^-Q2\.00$|^Q-2\.00$/);
  });

  it('rejects anything that is not a numeric(12,2) string', () => {
    for (const bad of ['40', '40.0', '40.000', '4e2', 'NaN', '', ' 40.00', '40,00']) {
      expect(() => formatMoney(bad, 'GTQ'), bad).toThrow(RangeError);
    }
  });
});
