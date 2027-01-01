import { describe, expect, it } from 'vitest';
import { currentMonth, monthName, monthRange, shiftMonth } from '../../src/screens/admin/month';

describe('months', () => {
  it('takes the month in the business time zone, not UTC', () => {
    expect(currentMonth(new Date('2026-12-01T03:00:00Z'), 'America/Guatemala')).toBe('2026-11');
  });

  it('ranges a month and never past today', () => {
    expect(monthRange('2026-02', '2026-11-28')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2026-11', '2026-11-28')).toEqual({ from: '2026-11-01', to: '2026-11-28' });
  });

  it('names and moves months across the year', () => {
    expect(monthName('2026-11')).toBe('noviembre de 2026');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});
