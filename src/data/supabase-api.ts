import type { SupabaseClient } from '@supabase/supabase-js';
import { ApiError, type ApiClient, type RequestOptions } from '../api/client';
import { summaryFromMonthly, type MonthlyData } from '../domain/summary-builder';
import { resolveRoute, type Method, type RpcCall } from './routes';

/** Negocio elegido: va en `x-business-id` para quien trabaja en varios. */
export interface BusinessSelection {
  current(): string | null;
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

/**
 * Traduce el error de PostgREST al de la API: las funciones responden PTxxx (estado HTTP) con el
 * código en `message`. Lo demás es un fallo del servidor; su detalle nunca llega a la pantalla.
 */
export function toApiError(error: PostgrestLikeError, status: number): ApiError {
  const code = error.code ?? '';
  if (/^PT\d{3}$/.test(code)) {
    return new ApiError(Number(code.slice(2)), error.message ?? 'error', error.details || null);
  }
  if (code === '42501' || status === 401)
    return new ApiError(status === 401 ? 401 : 403, 'forbidden');
  if (status === 0) return new ApiError(0, 'network_error');
  // El código de Postgres o PostgREST va en `field` para poder diagnosticar; nunca el mensaje.
  return new ApiError(status >= 400 ? status : 500, 'server_error', code || null);
}

function transform(result: unknown, kind: RpcCall['transform']): unknown {
  return kind === 'monthly-summary' ? summaryFromMonthly(result as MonthlyData) : result;
}

/** El mismo ApiClient que usaban las pantallas, ahora sobre las funciones de Supabase. */
export function createSupabaseApi(client: SupabaseClient, business: BusinessSelection): ApiClient {
  async function send<T>(
    method: Method,
    path: string,
    body: unknown,
    options: RequestOptions = {},
  ) {
    const route = resolveRoute(method, path, body);
    if (!route) throw new ApiError(404, 'not_found');
    let request = client.rpc(route.rpc, { p: route.args });
    const businessId = business.current();
    if (businessId) request = request.setHeader('x-business-id', businessId);
    if (options.signal) request = request.abortSignal(options.signal);
    const { data, error, status } = await request;
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (error) throw toApiError(error, status);
    return transform(data, route.transform) as T;
  }

  return {
    get: (path, options) => send('GET', path, undefined, options),
    post: (path, body, options) => send('POST', path, body ?? {}, options),
    patch: (path, body, options) => send('PATCH', path, body, options),
  };
}
