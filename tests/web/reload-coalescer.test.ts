import { describe, expect, it } from 'vitest';
import { ReloadCoalescer } from '../../src/api/reload-coalescer';

describe('ReloadCoalescer', () => {
  it('asks right away when nothing is on the way', () => {
    const reloads = new ReloadCoalescer();
    expect(reloads.request()).toBe(true);
    expect(reloads.finish()).toBe(false);
    expect(reloads.request()).toBe(true);
  });

  it('turns a burst of reloads during a request into a single one after it', () => {
    const reloads = new ReloadCoalescer();
    expect(reloads.request()).toBe(true);
    expect(reloads.request()).toBe(false);
    expect(reloads.request()).toBe(false);
    expect(reloads.request()).toBe(false);
    expect(reloads.finish()).toBe(true); // una sola más, con lo último
    expect(reloads.finish()).toBe(false);
  });
});
