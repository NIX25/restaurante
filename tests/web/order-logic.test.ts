import type { ProductView } from '@/contract';
import { describe, expect, it } from 'vitest';
import {
  addProduct,
  buildOrder,
  deliveryLabel,
  emptyDraft,
  mapsLink,
  orderTotals,
  removeOne,
  whatsappLink,
} from '../../src/modules/counter/order-logic';

const product = (id: string, price: string): ProductView => ({
  id,
  name: id,
  price,
  categoryId: 'c',
  category: 'Labiales',
  categorySort: 0,
  areaId: null,
  isCombo: false,
  trackStock: true,
  active: true,
  comboItems: [],
  comboChoices: [],
});
const products = [product('labial', '85.00'), product('gloss', '55.00')];

describe('pedido nuevo', () => {
  it('suma productos y resta descuentos por producto y al pedido', () => {
    const draft = {
      ...emptyDraft(),
      lines: [
        { productId: 'labial', quantity: 2, discount: '5' },
        { productId: 'gloss', quantity: 1, discount: '' },
      ],
      discount: '10',
    };
    expect(orderTotals(draft, products)).toEqual({
      gross: '225.00',
      discount: '15.00',
      total: '210.00',
      problem: null,
    });
  });

  it('avisa si un descuento es mayor que el producto', () => {
    const draft = { ...emptyDraft(), lines: [{ productId: 'gloss', quantity: 1, discount: '60' }] };
    expect(orderTotals(draft, products).problem).toMatch(/mayor que su precio/);
    expect(buildOrder(draft, products).error).toMatch(/mayor que su precio/);
  });

  it('pagado completo manda el total; apartado con anticipo manda el anticipo', () => {
    const lines = [{ productId: 'labial', quantity: 1, discount: '' }];
    expect(buildOrder({ ...emptyDraft(), lines }, products).body).toEqual({
      items: [{ productId: 'labial', quantity: 1 }],
      delivered: true,
      payment: { amount: '85.00', method: 'cash' },
    });
    const reserved = buildOrder(
      {
        ...emptyDraft(),
        lines,
        delivered: false,
        pay: 'partial',
        amount: '20',
        method: 'transfer',
        customer: { name: ' Ana ', phone: '', address: 'Zona 1' },
        deliverOn: '2027-01-10',
      },
      products,
    ).body;
    expect(reserved).toMatchObject({
      delivered: false,
      payment: { amount: '20.00', method: 'transfer' },
      customer: { name: 'Ana', address: 'Zona 1' },
      deliverOn: '2027-01-10',
    });
  });

  it('sin productos o con anticipo mayor al total no se guarda', () => {
    expect(buildOrder(emptyDraft(), products).error).toMatch(/al menos un producto/);
    const lines = [{ productId: 'gloss', quantity: 1, discount: '' }];
    expect(
      buildOrder({ ...emptyDraft(), lines, pay: 'partial', amount: '60' }, products).error,
    ).toMatch(/mayor que el total/);
  });

  it('agregar y quitar de a uno', () => {
    const one = addProduct([], 'gloss');
    expect(addProduct(one, 'gloss')).toEqual([{ productId: 'gloss', quantity: 2, discount: '' }]);
    expect(removeOne(one, 'gloss')).toEqual([]);
  });
});

describe('contacto y entrega', () => {
  it('WhatsApp con +502 para 8 dígitos', () => {
    expect(whatsappLink('5555-1234')).toBe('https://wa.me/50255551234');
    expect(whatsappLink('+1 (555) 123-4567')).toBe('https://wa.me/15551234567');
    expect(whatsappLink('12')).toBeNull();
  });

  it('mapa con la dirección y fecha local legible', () => {
    expect(mapsLink('Zona 1, casa 4')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Zona%201%2C%20casa%204',
    );
    expect(mapsLink('  ')).toBeNull();
    expect(deliveryLabel('2027-01-10')).toMatch(/10/);
    expect(deliveryLabel(null)).toBeNull();
  });
});
