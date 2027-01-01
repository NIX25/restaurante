import { describe, expect, it } from 'vitest';
import { changes, emptyDraft, validateDraft } from '../../src/screens/admin/product-form';

describe('validateDraft', () => {
  it('builds a plain product with its area and a normalized price', () => {
    const { body, errors } = validateDraft({
      ...emptyDraft('drinks'),
      name: '  Gallo  ',
      price: '13',
      areaId: 'bar',
    });
    expect(errors).toEqual({});
    expect(body).toEqual({
      name: 'Gallo',
      price: '13.00',
      category: 'drinks',
      areaId: 'bar',
      isCombo: false,
      trackStock: false,
    });
  });

  it('builds a combo without area and with its components', () => {
    const { body } = validateDraft({
      ...emptyDraft(),
      name: 'Combo Grillo',
      price: '85,00',
      isCombo: true,
      components: [{ productId: 'cubetazo', quantity: 1 }],
    });
    expect(body).toMatchObject({ areaId: null, isCombo: true, price: '85.00' });
    expect(body?.comboItems).toEqual([{ productId: 'cubetazo', quantity: 1 }]);
  });

  it('explains every missing field in plain words', () => {
    expect(validateDraft(emptyDraft()).errors).toEqual({
      name: 'Escribe el nombre como sale en el menú.',
      price: 'Escribe un precio como 35 o 35.50.',
      areaId: 'Elige quién lo prepara.',
    });
    expect(validateDraft({ ...emptyDraft(), name: 'X', price: '1', isCombo: true }).errors).toEqual(
      {
        components: 'Agrega al menos un producto o una parte a elegir.',
      },
    );
  });
});

describe('changes', () => {
  it('keeps only what changed', () => {
    expect(changes({ name: 'Gallo', price: '13.00' }, { name: 'Gallo', price: '14.00' })).toEqual({
      price: '14.00',
    });
    expect(changes({ name: 'Gallo' }, { name: 'Gallo' })).toEqual({});
  });
});

describe('validateDraft trackStock', () => {
  it('sends trackStock for a product and never for a combo', () => {
    const product = {
      ...emptyDraft('drinks'),
      name: 'Gallo',
      price: '15',
      areaId: 'a',
      trackStock: true,
    };
    expect(validateDraft(product).body?.trackStock).toBe(true);
    const combo = {
      ...product,
      isCombo: true,
      components: [{ productId: 'p', quantity: 5 }],
    };
    expect(validateDraft(combo).body?.trackStock).toBe(false);
  });
});

describe('validateDraft combo choices', () => {
  const combo = { ...emptyDraft(), name: 'Cubetazo', price: '60', isCombo: true };

  it('builds a combo made only of a choice', () => {
    const body = validateDraft({
      ...combo,
      choices: [{ label: ' Cervezas ', quantity: 5, productIds: ['gallo', 'cabro'] }],
    }).body;
    expect(body).toMatchObject({
      comboChoices: [{ label: 'Cervezas', quantity: 5, productIds: ['gallo', 'cabro'] }],
    });
    expect(body).not.toHaveProperty('comboItems');
  });

  it('asks for a name and at least two options per choice', () => {
    expect(
      validateDraft({ ...combo, choices: [{ label: '', quantity: 5, productIds: ['a', 'b'] }] })
        .errors.choices,
    ).toBe('Ponle nombre a cada parte a elegir (Cervezas, Salsa…).');
    expect(
      validateDraft({ ...combo, choices: [{ label: 'X', quantity: 5, productIds: ['a'] }] }).errors
        .choices,
    ).toBe('Cada parte a elegir necesita al menos dos opciones; con una sola es una parte fija.');
  });
});
