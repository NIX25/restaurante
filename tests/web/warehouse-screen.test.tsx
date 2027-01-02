import type { BusinessView, SessionView } from '@/contract';
import type { PurchaseRequestView, WarehouseView } from '@/contract/stock';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../src/api/client';
import { AuthContext, type AuthProvider } from '../../src/auth/auth-provider';
import { BusinessContext, SessionContext } from '../../src/boot/contexts';
import { WarehouseScreen } from '../../src/screens/admin/stock/warehouse-screen';

const request: PurchaseRequestView = {
  id: 'r1',
  status: 'pending',
  kind: 'supply',
  itemId: 's1',
  name: 'Carne',
  unit: 'libra',
  requestedQuantity: 10,
  boughtQuantity: null,
  note: 'molida',
  requestedBy: 'Ana',
  requestedAt: '2027-01-01T18:00:00.000Z',
  resolvedAt: null,
};
const data: WarehouseView = {
  items: [
    {
      kind: 'supply',
      id: 's1',
      name: 'Carne',
      unit: 'libra',
      category: null,
      quantity: 2,
      suggested: 8,
    },
    {
      kind: 'supply',
      id: 's2',
      name: 'Limón',
      unit: 'unidad',
      category: null,
      quantity: 0,
      suggested: 3,
    },
  ],
  pending: [request],
  recent: [],
};
const business = { id: 'b', name: 'DLG', timezone: 'America/Guatemala', currency: 'GTQ' };

let host: HTMLElement;
let root: Root;
const post = vi.fn(() => Promise.resolve({}));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  post.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function open(permissions: string[]) {
  const get = (path: string) =>
    Promise.resolve(
      path === '/api/stock/warehouse' ? data : [{ id: 'c1', name: 'Insumos', active: true }],
    );
  const session = { modules: ['stock'], permissions, settings: {} } as unknown as SessionView;
  await act(async () => {
    root.render(
      <MemoryRouter>
        <AuthContext
          value={{ auth: {} as AuthProvider, api: { get, post } as unknown as ApiClient }}
        >
          <BusinessContext value={{ business: business as unknown as BusinessView, logo: null }}>
            <SessionContext value={session}>
              <WarehouseScreen />
            </SessionContext>
          </BusinessContext>
        </AuthContext>
      </MemoryRouter>,
    );
    await Promise.resolve();
  });
}

const button = (text: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  if (!found) throw new Error(`no hay botón "${text}"`);
  return found;
};
const click = (text: string) => act(async () => button(text).click());
const control = (label: string) => {
  const found = [...host.querySelectorAll('label')].find((l) => l.textContent === label);
  return document.getElementById(found?.htmlFor ?? '') as HTMLInputElement | HTMLSelectElement;
};
/** Escribe como lo haría una persona: React escucha el evento, no la propiedad. */
const type = (label: string, value: string) =>
  act(async () => {
    const element = control(label);
    const select = element instanceof HTMLSelectElement;
    const proto = select ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, value);
    element.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
  });

describe('Bodega', () => {
  it('cocina pide con la cantidad sugerida y no puede marcar comprado', async () => {
    await open(['stock.request']);
    expect(host.textContent).toContain('Pedido: 10');
    await click('Limón');
    expect(control('Cuánto hace falta').value).toBe('3');
    await act(async () => control('Cuánto hace falta').form?.requestSubmit());
    expect(post).toHaveBeenCalledWith('/api/stock/requests', {
      kind: 'supply',
      id: 's2',
      quantity: 3,
    });
    expect(host.querySelector('[role=status]')?.textContent).toContain('Limón: 3 unidades');

    await click('Por comprar (1)');
    expect(host.textContent).toContain('Ana');
    expect(host.textContent).not.toContain('Marcar como comprado');
    expect(host.textContent).toContain('los anota la caja o el dueño');
  });

  it('avisa de un nombre parecido al agregar algo que no está', async () => {
    await open(['stock.request']);
    await type('¿Qué hace falta?', 'limón criollo');
    await click('Agregar «limón criollo» como nuevo');
    const similar = host.querySelector<HTMLButtonElement>('[role=status] button');
    expect(similar?.textContent).toBe('Limón');
    await act(async () => similar?.click());
    expect(host.textContent).not.toContain('No está en la lista');
    expect(control('Cuánto hace falta').value).toBe('3');
  });

  it('al buscar deja solo lo más parecido y Enter abre el primero', async () => {
    await open(['stock.request']);
    await type('¿Qué hace falta?', 'limom');
    expect(host.textContent).not.toContain('Carne');
    await act(async () => control('¿Qué hace falta?').form?.requestSubmit());
    expect(control('Cuánto hace falta').value).toBe('3');
  });

  it('la caja anota menos de lo pedido y lo que falta sigue pendiente', async () => {
    await open(['stock.request', 'stock.read', 'stock.record']);
    await click('Marcar como comprado');
    await type('Unidades', '6');
    await type('Precio de cada una', '25');
    await type('Gasto', 'c1');
    expect(host.textContent).toContain('lo que falta (4)');
    await act(async () => control('Unidades').form?.requestSubmit());
    expect(post).toHaveBeenCalledWith('/api/stock/requests/r1/buy', {
      packs: 6,
      unitsPerPack: 1,
      packPrice: '25.00',
      categoryId: 'c1',
      paidFromDrawer: true,
      keepRemaining: true,
    });
  });
});
