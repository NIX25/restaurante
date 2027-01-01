import { describe, expect, it } from 'vitest';
import { tabStanding } from '../../src/screens/tab-standing';

const tab = (total: string, paid: string, pending: string, balance: string) => ({
  total,
  paid,
  pending,
  balance,
});

describe('tabStanding', () => {
  it.each([
    [tab('119.00', '0.00', '0.00', '119.00'), 'pending', 'Por cobrar Q119.00'],
    [tab('85.00', '50.00', '0.00', '35.00'), 'pending', 'Pago parcial: faltan Q35.00'],
    [tab('85.00', '50.00', '50.00', '35.00'), 'pending', 'Pago parcial: faltan Q35.00'],
    [tab('49.00', '49.00', '0.00', '0.00'), 'paid', 'Pagada'],
    [tab('49.00', '49.00', '20.00', '0.00'), 'pending', 'Pagada, falta confirmar Q20.00 en caja'],
    [tab('0.00', '0.00', '0.00', '0.00'), 'pending', 'Sin pedidos'],
    [tab('35.00', '40.00', '0.00', '-5.00'), 'pending', 'Saldo a favor Q5.00'],
    [tab('35.00', '35.50', '0.00', '-0.50'), 'pending', 'Saldo a favor Q0.50'],
  ])('%o -> %s %s', (input, status, label) => {
    expect(tabStanding(input, 'GTQ')).toEqual({ status, label });
  });
});
