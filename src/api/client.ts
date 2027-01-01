/** Error de la API con su código (`not_staff`, `tab_closed`...). `status` 0 = sin red. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** Campo que no pasó la validación (`validation_error`), si la base lo dijo. */
    readonly field: string | null = null,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export interface RequestOptions {
  signal?: AbortSignal | undefined;
}

/**
 * Lo que usan las pantallas. Las rutas son las mismas de la plataforma (`/api/core/tabs/:id`);
 * el adaptador de Supabase (src/data/supabase-api.ts) las traduce a funciones de la base.
 */
export interface ApiClient {
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
}
