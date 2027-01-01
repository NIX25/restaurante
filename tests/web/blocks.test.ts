import { describe, expect, it } from 'vitest';
import { parseBlocks } from '../../src/screens/admin/blocks';

describe('parseBlocks', () => {
  it('reads minutes separated by commas or spaces, sorted and without repeats', () => {
    expect(parseBlocks('60, 30')).toEqual([30, 60]);
    expect(parseBlocks('30 30 90')).toEqual([30, 90]);
  });

  it('rejects empty, non-integers, out of range and more than six sizes', () => {
    for (const raw of ['', 'media', '2', '30.5', '700', '10,20,30,40,50,60,70']) {
      expect(parseBlocks(raw)).toBeNull();
    }
  });
});
