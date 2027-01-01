import { useEffect, useState } from 'react';

/** Hora actual que avanza cada `intervalMs`: los "hace N min" no se congelan en pantalla. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
