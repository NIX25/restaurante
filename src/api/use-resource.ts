import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ReloadCoalescer } from './reload-coalescer';

export interface Resource<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

/**
 * Estado de servidor minimo (decisions/0018): carga al cambiar `key` y en cada `reload()`.
 * Las recargas se agrupan (ReloadCoalescer): como mucho una petición en camino, y una sola más al
 * terminar si llegaron avisos mientras tanto. Al desmontar o cambiar de `key` se cancela con
 * AbortController. `key` null = no cargar todavia.
 */
export function useResource<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
): Resource<T> {
  const fetcherRef = useRef(fetcher);
  useLayoutEffect(() => {
    fetcherRef.current = fetcher;
  });
  const [state, setState] = useState<{
    key: string | null;
    data?: T;
    error?: unknown;
    loading: boolean;
  }>({ key, loading: key !== null });
  // Otra clave = otro recurso: no se muestran datos ni errores del anterior.
  if (state.key !== key) setState({ key, loading: key !== null });
  const [attempt, setAttempt] = useState(0);
  const session = useRef<{ controller: AbortController; reloads: ReloadCoalescer } | null>(null);

  // Una sesión por clave: se cancela al cambiar de recurso o desmontar.
  useEffect(() => {
    if (key === null) return;
    const current = { controller: new AbortController(), reloads: new ReloadCoalescer() };
    session.current = current;
    return () => {
      current.controller.abort();
      if (session.current === current) session.current = null;
    };
  }, [key]);

  useEffect(() => {
    const current = session.current;
    if (key === null || !current || !current.reloads.request()) return;
    const { signal } = current.controller;
    const load = () => {
      // Reintento: se conserva el dato anterior pero no el error, para que se vea que está cargando.
      setState((prev) => ({
        key,
        ...(prev.key === key && prev.data !== undefined ? { data: prev.data } : {}),
        loading: true,
      }));
      const settle = (next: { data?: T; error?: unknown }) => {
        if (signal.aborted) return;
        const again = current.reloads.finish();
        setState({ key, ...next, loading: again });
        if (again) load();
      };
      fetcherRef.current(signal).then(
        (data) => settle({ data }),
        (error: unknown) => settle({ error }),
      );
    };
    load();
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data: state.data, error: state.error, loading: state.loading, reload };
}
