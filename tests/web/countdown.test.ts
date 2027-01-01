import { describe, expect, it } from 'vitest';
import { clock, countdown, duration } from '../../src/modules/timer/countdown';

const at = (hhmmss: string) => new Date(`2026-11-28T${hhmmss}.000Z`).getTime();
const end = '2026-11-28T21:00:00.000Z';

describe('countdown', () => {
  it('runs until the paid time ends, then counts the overtime against the grace', () => {
    expect(countdown(end, at('20:25:48'), 10)).toEqual({ state: 'running', secondsLeft: 2052 });
    expect(countdown(end, at('21:00:00'), 10)).toEqual({
      state: 'overdue',
      minutesOver: 0,
      beyondGrace: false,
    });
    expect(countdown(end, at('21:10:59'), 10)).toMatchObject({
      minutesOver: 10,
      beyondGrace: false,
    });
    expect(countdown(end, at('21:11:00'), 10)).toMatchObject({
      minutesOver: 11,
      beyondGrace: true,
    });
    expect(countdown(null, at('21:00:00'), 10)).toEqual({ state: 'idle' });
  });
});

describe('clock and duration', () => {
  it('formats the countdown and block sizes', () => {
    expect(clock(2052)).toBe('34:12');
    expect(clock(45)).toBe('0:45');
    expect(clock(3909)).toBe('1:05:09');
    expect(duration(30)).toBe('30 min');
    expect(duration(60)).toBe('1 h');
    expect(duration(90)).toBe('1 h 30 min');
  });
});
