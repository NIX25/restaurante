import { z } from 'zod';

// Públicas por diseño (van en el JS del navegador): la seguridad la ponen la RLS y las funciones
// de la base. Nunca poner aquí una clave de servicio ni la contraseña de la base.
const envSchema = z.object({
  VITE_SUPABASE_URL: z.url({ protocol: /^https?$/ }),
  VITE_SUPABASE_ANON_KEY: z.string().min(20),
});

export type SupabaseEnv = { url: string; anonKey: string };

/** Falla al arrancar si falta una variable: mejor una pantalla clara que errores sueltos. */
export function readSupabaseEnv(env: Record<string, unknown> = import.meta.env): SupabaseEnv {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Configuración incompleta: ${missing} (ver .env.example)`);
  }
  return { url: parsed.data.VITE_SUPABASE_URL, anonKey: parsed.data.VITE_SUPABASE_ANON_KEY };
}
