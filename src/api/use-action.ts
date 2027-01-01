import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { errorMessage } from './error-messages';

export interface Action<A extends unknown[], R> {
  run: (...args: A) => Promise<R | undefined>;
  pending: boolean;
  /** Mensaje en español del último fallo; se borra al volver a intentar. */
  error: string | null;
  clearError: () => void;
}

/**
 * Mutación con estado: un solo envío a la vez (el doble toque no duplica pedidos ni pagos) y
 * el error traducido. Devuelve undefined si falló o si ya había uno en curso.
 */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>): Action<A, R> {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const fnRef = useRef(fn);
  useLayoutEffect(() => {
    fnRef.current = fn;
  });

  const run = useCallback(async (...args: A) => {
    if (busy.current) return undefined;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      return await fnRef.current(...args);
    } catch (e) {
      setError(errorMessage(e));
      return undefined;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  return { run, pending, error, clearError };
}
