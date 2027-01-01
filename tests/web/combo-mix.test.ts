import type { ItemView, ProductView } from '@/contract';
import { describe, expect, it } from 'vitest';
import {
  defaultMix,
  mixFromItem,
  mixPayload,
  mixSummary,
  sameMix,
  shiftPick,
} from '../../src/screens/tab/combo-mix';

const bucket = {
  id: 'bucket',
  name: 'Cubetazo',
  comboChoices: [{ id: 'beers', label: 'Cervezas', quantity: 5, productIds: ['gallo', 'cabro'] }],
} as ProductView;
const three = {
  ...bucket,
  comboChoices: [{ id: 'beers', label: 'Cervezas', quantity: 3, productIds: ['a', 'b', 'c'] }],
} as ProductView;
const names = new Map([
  ['gallo', 'Gallo'],
  ['cabro', 'Cabro'],
]);

describe('combo mix', () => {
  it('starts with everything in the first option', () => {
    expect(defaultMix(bucket)).toEqual({ beers: { gallo: 5, cabro: 0 } });
  });

  it('moves one unit between options so the total never changes', () => {
    const one = shiftPick(bucket, defaultMix(bucket), 'beers', 'cabro', 1);
    expect(one).toEqual({ beers: { gallo: 4, cabro: 1 } });
    expect(shiftPick(bucket, one, 'beers', 'cabro', -1)).toEqual(defaultMix(bucket));
  });

  it('does nothing when there is nothing to move', () => {
    const start = defaultMix(bucket);
    expect(shiftPick(bucket, start, 'beers', 'gallo', 1)).toBe(start);
    expect(shiftPick(bucket, start, 'beers', 'cabro', -1)).toBe(start);
  });

  it('takes from the first option that has units, with three options', () => {
    let mix = defaultMix(three);
    mix = shiftPick(three, mix, 'beers', 'c', 1);
    mix = shiftPick(three, mix, 'beers', 'b', 1);
    expect(mix).toEqual({ beers: { a: 1, b: 1, c: 1 } });
    // −1 en la primera opción la pasa a la siguiente.
    expect(shiftPick(three, mix, 'beers', 'a', -1)).toEqual({ beers: { a: 0, b: 2, c: 1 } });
  });

  it('sends only the options with units and reads well', () => {
    const mix = { beers: { gallo: 2, cabro: 3 } };
    expect(mixPayload(mix)).toEqual([
      {
        choiceId: 'beers',
        picks: [
          { productId: 'gallo', quantity: 2 },
          { productId: 'cabro', quantity: 3 },
        ],
      },
    ]);
    expect(mixSummary(mix, names)).toBe('2 Gallo, 3 Cabro');
    expect(mixSummary(defaultMix(bucket), names)).toBe('5 Gallo');
  });

  it('reads the mix per combo back from an ordered item', () => {
    const item = {
      quantity: 2,
      children: [
        { productId: 'gallo', comboChoiceId: 'beers', quantity: 4, status: 'pending' },
        { productId: 'cabro', comboChoiceId: 'beers', quantity: 6, status: 'pending' },
        { productId: 'cabro', comboChoiceId: 'beers', quantity: 9, status: 'voided' },
      ],
    } as ItemView;
    const mix = mixFromItem(bucket, item);
    expect(mix).toEqual({ beers: { gallo: 2, cabro: 3 } });
    expect(sameMix(mix, { beers: { gallo: 2, cabro: 3 } })).toBe(true);
    expect(sameMix(mix, defaultMix(bucket))).toBe(false);
  });
});
