import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/api/client';
import { authMessage } from '../../src/auth/supabase-auth';
import { readSupabaseEnv } from '../../src/data/env';
import { resolveRoute } from '../../src/data/routes';
import { createSupabaseApi, toApiError } from '../../src/data/supabase-api';

const ID = '5b3c1e4a-1111-4222-8333-444455556666';

describe('rutas → funciones de la base', () => {
  it('combina parámetros, búsqueda y cuerpo en un solo objeto', () => {
    expect(
      resolveRoute('POST', `/api/core/tabs/${ID}/items`, { productId: 'p', quantity: 2 }),
    ).toEqual({
      rpc: 'item_add',
      args: { productId: 'p', quantity: 2, tabId: ID },
    });
    expect(resolveRoute('GET', '/api/core/tabs?status=open', undefined)).toEqual({
      rpc: 'tabs_list',
      args: { status: 'open' },
    });
  });

  it('el id de la ruta gana sobre uno que venga en el cuerpo', () => {
    expect(
      resolveRoute('PATCH', `/api/core/products/${ID}`, { id: 'otro', price: '10' })?.args,
    ).toEqual({
      id: ID,
      price: '10',
    });
  });

  it('existencias: el tipo de movimiento elige la función y la ruta dice si es producto o insumo', () => {
    expect(
      resolveRoute('POST', `/api/stock/supplies/${ID}/movements`, { type: 'waste', amount: 2 }),
    ).toEqual({
      rpc: 'stock_waste',
      args: { amount: 2, kind: 'supply', id: ID },
    });
    expect(
      resolveRoute('POST', `/api/stock/products/${ID}/movements`, { type: 'purchase', packs: 1 })
        ?.rpc,
    ).toBe('stock_purchase');
  });

  it('bodega: comprar y quitar usan el id de la solicitud', () => {
    expect(resolveRoute('POST', `/api/stock/requests/${ID}/buy`, { packs: 2 })).toEqual({
      rpc: 'purchase_request_buy',
      args: { packs: 2, id: ID },
    });
    expect(resolveRoute('POST', `/api/stock/requests/${ID}/cancel`, {})).toEqual({
      rpc: 'purchase_request_cancel',
      args: { id: ID },
    });
    expect(resolveRoute('POST', '/api/stock/requests', { quantity: 1 })?.rpc).toBe(
      'purchase_request_save',
    );
    expect(resolveRoute('GET', '/api/stock/warehouse', undefined)?.rpc).toBe('warehouse');
  });

  it('rutas fijas no se confunden con las de id; lo desconocido da null', () => {
    expect(resolveRoute('GET', '/api/orders/tables/all', undefined)?.rpc).toBe('tables_all');
    expect(resolveRoute('GET', '/api/core/cash-closures/current', undefined)?.rpc).toBe(
      'cash_current',
    );
    expect(resolveRoute('GET', '/api/nada', undefined)).toBeNull();
    expect(resolveRoute('DELETE' as never, '/api/core/tabs', undefined)).toBeNull();
  });

  it('el resumen mensual se arma en el navegador', () => {
    expect(resolveRoute('GET', '/api/core/reports/monthly?month=2026-12', undefined)).toMatchObject(
      {
        rpc: 'report_monthly',
        transform: 'monthly-summary',
      },
    );
  });
});

describe('errores', () => {
  it('PTxxx de la base es el estado HTTP y el código', () => {
    const error = toApiError({ code: 'PT409', message: 'tab_closed', details: '' }, 409);
    expect(error).toMatchObject({ status: 409, code: 'tab_closed', field: null });
    expect(
      toApiError({ code: 'PT400', message: 'validation_error', details: 'quantity' }, 400).field,
    ).toBe('quantity');
  });

  it('un error interno nunca muestra su detalle', () => {
    expect(
      toApiError({ code: '23505', message: 'duplicate key value violates...' }, 409),
    ).toMatchObject({
      status: 409,
      code: 'server_error',
      field: '23505',
    });
    expect(toApiError({ code: '42501', message: 'permission denied' }, 401).status).toBe(401);
  });

  it('el login nunca dice si la cuenta existe', () => {
    expect(authMessage({ code: 'invalid_credentials', status: 400 } as never)).toBe(
      'Usuario o contraseña incorrectos.',
    );
    expect(authMessage({ code: 'user_not_found', status: 400 } as never)).toBe(
      'Usuario o contraseña incorrectos.',
    );
    expect(authMessage(null)).toBeNull();
  });

  it('al crear cuenta, un fallo del servidor se dice como tal y con su código', () => {
    expect(authMessage({ code: 'unexpected_failure', status: 500 } as never, 'signup')).toMatch(
      /problema del servidor.*unexpected_failure/,
    );
    expect(authMessage({ code: 'email_address_invalid', status: 400 } as never, 'signup')).toMatch(
      /no se puede usar/,
    );
  });
});

describe('adaptador', () => {
  function fakeClient(result: { data?: unknown; error?: unknown; status?: number }) {
    const headers: Record<string, string> = {};
    const builder = {
      setHeader(name: string, value: string) {
        headers[name] = value;
        return builder;
      },
      abortSignal: () => builder,
      then: (resolve: (v: unknown) => void) =>
        resolve({ data: null, error: null, status: 200, ...result }),
    };
    const rpc = vi.fn(() => builder);
    return { client: { rpc } as unknown as SupabaseClient, rpc, headers };
  }

  it('manda el negocio elegido en x-business-id y el objeto `p`', async () => {
    const { client, rpc, headers } = fakeClient({ data: [{ id: 'a' }] });
    const api = createSupabaseApi(client, { current: () => ID });
    expect(await api.get('/api/prep/areas')).toEqual([{ id: 'a' }]);
    expect(rpc).toHaveBeenCalledWith('prep_areas', { p: {} });
    expect(headers['x-business-id']).toBe(ID);
  });

  it('traduce el error y una ruta inexistente da 404 sin llamar a la base', async () => {
    const { client, rpc } = fakeClient({
      error: { code: 'PT403', message: 'forbidden' },
      status: 403,
    });
    const api = createSupabaseApi(client, { current: () => null });
    await expect(api.post('/api/core/tabs', {})).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    });
    await expect(api.get('/api/desconocida')).rejects.toBeInstanceOf(ApiError);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('configuración', () => {
  it('falla claro si falta una variable', () => {
    expect(() => readSupabaseEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toThrow(
      /VITE_SUPABASE_ANON_KEY/,
    );
    expect(
      readSupabaseEnv({
        VITE_SUPABASE_URL: 'https://x.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'a'.repeat(30),
      }),
    ).toEqual({ url: 'https://x.supabase.co', anonKey: 'a'.repeat(30) });
  });
});
