import { createClient } from '@supabase/supabase-js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SupabaseAuth } from './auth/supabase-auth';
import { readSupabaseEnv } from './data/env';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const env = readSupabaseEnv();
// PKCE y sesión en este navegador (la app es estática: no hay servidor propio que guarde cookies).
const client = createClient(env.url, env.anonKey, {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

createRoot(root).render(
  <StrictMode>
    <App client={client} auth={new SupabaseAuth(client)} />
  </StrictMode>,
);
