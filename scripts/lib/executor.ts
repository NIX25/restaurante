/** Lo mínimo para hablar con Postgres: sirve igual con `postgres` (nube) y con PGlite (pruebas). */
export interface Executor {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Varias sentencias sin parámetros (un archivo de migración). */
  exec(text: string): Promise<void>;
  transaction<T>(fn: (tx: Executor) => Promise<T>): Promise<T>;
}
