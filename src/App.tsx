import type { SupabaseClient } from '@supabase/supabase-js';
import { useMemo } from 'react';
import { RouterProvider } from 'react-router';
import { AuthContext, type AuthProvider } from './auth/auth-provider';
import { createSupabaseApi } from './data/supabase-api';
import { SupabaseContext } from './realtime/realtime';
import { createRouter } from './router';

export function App({ client, auth }: { client: SupabaseClient; auth: AuthProvider }) {
  const value = useMemo(() => ({ auth, api: createSupabaseApi(client, auth) }), [client, auth]);
  const router = useMemo(() => createRouter(), []);
  return (
    <SupabaseContext value={client}>
      <AuthContext value={value}>
        <RouterProvider router={router} />
      </AuthContext>
    </SupabaseContext>
  );
}
