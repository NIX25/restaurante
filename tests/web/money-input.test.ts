import { describe, expect, it } from 'vitest';
import {
  changeDue,
  difference,
  exceeds,
  isPositive,
  parseMoneyInput,
  plus,
  surchargePreview,
} from '../../src/screens/cash/money-input';

describe('parseMoneyInput', () => {
  it.each([
    ['50', '50.00'],
    ['50.5', '50.50'],
    ['50,50', '50.50'],
    [' 0.05 ', '0.05'],
  ])('reads %s as %s', (raw, expected) => {
    expect(parseMoneyInput(raw)).toBe(expected);
  });

  it.each(['', '-5', '5.555', 'abc', '1e3', '12345678901', '5.'])('rejects %j', (raw) => {
    expect(parseMoneyInput(raw)).toBeNull();
  });
});

describe('cash arithmetic in cents', () => {
  it('previews the card surcharge rounded up like the server', () => {
    expect(surchargePreview('40.00', 0.05)).toBe('2.00');
    expect(surchargePreview('17.50', 0.05)).toBe('0.88');
    expect(plus('35.00', surchargePreview('35.00', 0.05))).toBe('36.75');
  });

  it('computes change, or null when the cash received is short', () => {
    expect(changeDue('100.00', '35.00')).toBe('65.00');
    expect(changeDue('35.00', '35.00')).toBe('0.00');
    expect(changeDue('20.00', '35.00')).toBeNull();
  });

  it('signs the drawer difference and compares amounts', () => {
    expect(difference('195.00', '200.00')).toBe('-5.00');
    expect(difference('200.10', '200.00')).toBe('0.10');
    expect(exceeds('35.01', '35.00')).toBe(true);
    expect(exceeds('35.00', '35.00')).toBe(false);
    expect(isPositive('0.00')).toBe(false);
  });
});
