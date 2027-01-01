// Supabase Auth solo entiende correo o teléfono. Quien no usa correo entra con un nombre de
// usuario, que se guarda como un correo interno en un dominio reservado (RFC 2606: `.invalid`
// nunca existe, así que jamás se manda un mensaje a nadie por error).

export const USERNAME_DOMAIN = 'usuarios.restaurante.invalid';
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type Identity =
  { ok: true; email: string; kind: 'email' | 'username' } | { ok: false; message: string };

/** "ana.lopez" → correo interno; "ana@gmail.com" → tal cual. Sin tildes ni espacios en el usuario. */
export function toIdentity(input: string): Identity {
  const value = input.trim().toLowerCase();
  if (value.includes('@')) {
    return EMAIL.test(value)
      ? { ok: true, email: value, kind: 'email' }
      : { ok: false, message: 'Ese correo no está bien escrito.' };
  }
  if (!USERNAME.test(value)) {
    return {
      ok: false,
      message:
        'El usuario lleva de 3 a 30 letras o números, sin espacios ni tildes (puede usar . - _).',
    };
  }
  return { ok: true, email: `${value}@${USERNAME_DOMAIN}`, kind: 'username' };
}

/** Lo que se muestra de una cuenta: el usuario sin el dominio interno. */
export function displayIdentity(email: string): string {
  const suffix = `@${USERNAME_DOMAIN}`;
  return email.endsWith(suffix) ? email.slice(0, -suffix.length) : email;
}
