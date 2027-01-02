import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useBusiness } from '../boot/contexts';

export type ChangeTopic = 'tabs' | 'tables' | 'timer' | 'prep' | 'cash' | 'catalog' | 'stock';

type Listener = (topic: string) => void;

export const SupabaseContext = createContext<SupabaseClient | null>(null);
const RealtimeContext = createContext<Set<Listener> | null>(null);

/**
 * Un canal por sesión: escucha las filas de `change_signals` de su negocio (la RLS no deja ver
 * otras). El aviso solo dice qué cambió; cada pantalla vuelve a pedir sus datos.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const client = useContext(SupabaseContext);
  const { business } = useBusiness();
  const [listeners] = useState(() => new Set<Listener>());
  useEffect(() => {
    if (!client) return;
    const channel = client
      .channel(`signals:${business.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'change_signals',
          filter: `business_id=eq.${business.id}`,
        },
        (payload) => {
          const topic = (payload.new as { topic?: unknown } | null)?.topic;
          if (typeof topic === 'string') for (const listener of listeners) listener(topic);
        },
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, business.id, listeners]);
  return <RealtimeContext value={listeners}>{children}</RealtimeContext>;
}

/** Llama `onChange` cuando la base avisa un cambio en alguno de los temas. */
export function useOnChange(topics: readonly ChangeTopic[], onChange: () => void): void {
  const listeners = useContext(RealtimeContext);
  const callback = useRef(onChange);
  useLayoutEffect(() => {
    callback.current = onChange;
  });
  const key = topics.join(',');
  useEffect(() => {
    if (!listeners) return;
    const wanted = new Set(key.split(','));
    const listener: Listener = (topic) => {
      if (wanted.has(topic)) callback.current();
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [listeners, key]);
}
