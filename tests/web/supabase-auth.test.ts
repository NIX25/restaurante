import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { SupabaseAuth } from '../../src/auth/supabase-auth';

const DLG = '11111111-1111-4111-8111-111111111111';
const MALA = '22222222-2222-4222-8222-222222222222';

/** Un Supabase de mentira: solo lo que usa SupabaseAuth, con cambios de sesión a mano. */
function fakeClient() {
  let listener: (event: string, session: { user: { id: string } } | null) => void = () => {};
  const client = {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: (fn: typeof listener) => {
        listener = fn;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      signOut: async () => {
        listener('SIGNED_OUT', null);
        return { error: null };
      },
    },
  } as unknown as SupabaseClient;
  return { client, signIn: (id: string) => listener('SIGNED_IN', { user: { id } }) };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('negocio elegido por cuenta', () => {
  it('otra cuenta en el mismo dispositivo no hereda el negocio de la anterior', async () => {
    const { client, signIn } = fakeClient();
    const auth = new SupabaseAuth(client, memoryStorage());
    await auth.ready();
    signIn('kevin');
    auth.chooseBusiness(DLG);
    expect(auth.current()).toBe(DLG);
    await auth.signOut();
    expect(auth.current()).toBeNull();
    signIn('mala-prueba');
    expect(auth.current()).toBeNull();
    auth.chooseBusiness(MALA);
    await auth.signOut();
    signIn('kevin');
    expect(auth.current()).toBe(DLG);
  });

  it('el negocio guardado por la versión anterior (de todas las cuentas) se descarta', async () => {
    const { client, signIn } = fakeClient();
    const auth = new SupabaseAuth(client, memoryStorage({ 'restaurante.business': DLG }));
    await auth.ready();
    signIn('mala-prueba');
    expect(auth.current()).toBeNull();
  });

  it('sin sesión no se elige negocio', async () => {
    const { client } = fakeClient();
    const auth = new SupabaseAuth(client, memoryStorage());
    await auth.ready();
    auth.chooseBusiness(DLG);
    expect(auth.current()).toBeNull();
  });
});
