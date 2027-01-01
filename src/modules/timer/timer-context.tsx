import type { TimerBoardView } from '@/contract/timer';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useOnChange } from '../../realtime/realtime';

/** Respaldo si el tiempo real se cae; los avisos llegan por Socket.IO. */
const REFRESH_MS = 30_000;

export interface TimerContextValue {
  board: TimerBoardView | undefined;
  /** Diferencia servidor − celular, para que el contador no dependa del reloj del teléfono. */
  skewMs: number;
  reload: () => void;
}

const TimerContext = createContext<TimerContextValue | null>(null);

/** Tablero del billar para toda la app: se recarga al aviso del tiempo real (respaldo cada 30 s). */
export function TimerProvider({ children }: { children: ReactNode }) {
  const { api } = useAuth();
  const { data, reload } = useResource('timer:board', async (signal) => {
    const board = await api.get<TimerBoardView>('/api/timer/board', { signal });
    return { board, skewMs: new Date(board.now).getTime() - Date.now() };
  });
  useOnChange(['timer', 'tabs'], reload);
  useEffect(() => {
    const id = setInterval(reload, REFRESH_MS);
    return () => clearInterval(id);
  }, [reload]);
  const value = useMemo(
    () => ({ board: data?.board, skewMs: data?.skewMs ?? 0, reload }),
    [data, reload],
  );
  return <TimerContext value={value}>{children}</TimerContext>;
}

export function useTimer(): TimerContextValue {
  const value = useContext(TimerContext);
  if (!value) throw new Error('useTimer must be used inside TimerProvider');
  return value;
}
