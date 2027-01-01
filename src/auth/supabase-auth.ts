import type { AuthError, SupabaseClient } from '@supabase/supabase-js';
import type { AuthOutcome, AuthProvider } from './auth-provider';

const BUSINESS_KEY = 'restaurante.business';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mensajes genéricos: nunca decir si un correo existe o no. */
export function authMessage(error: AuthError | null): AuthOutcome {
  if (!error) return null;
  if (error.status === 429 || error.code === 'over_request_rate_limit') {
    return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  }
  if (error.code === 'weak_password')
    return 'La contraseña es muy corta: usa al menos 8 caracteres.';
  if (error.code === 'user_already_exists' || error.code === 'email_exists') {
    return 'No se pudo crear la cuenta. Si ya tienes una, entra con tu contraseña.';
  }
  if (error.status === 0 || error.name === 'AuthRetryableFetchError') {
    return 'No hay conexión. Revisa la red y vuelve a intentar.';
  }
  return 'Correo o contraseña incorrectos.';
}

export class SupabaseAuth implements AuthProvider {
  readonly #client: SupabaseClient;
  readonly #storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  readonly #listeners = new Set<() => void>();
  readonly #ready: Promise<void>;
  #userId: string | null = null;
  #business: string | null;

  constructor(
    client: SupabaseClient,
    storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
  ) {
    this.#client = client;
    this.#storage = storage;
    const saved = storage.getItem(BUSINESS_KEY);
    this.#business = saved && UUID.test(saved) ? saved : null;
    this.#ready = client.auth
      .getSession()
      .then(({ data }) => this.#setUser(data.session?.user.id ?? null));
    client.auth.onAuthStateChange((_event, session) => this.#setUser(session?.user.id ?? null));
  }

  ready = (): Promise<void> => this.#ready;
  userId = (): string | null => this.#userId;
  current = (): string | null => this.#business;

  async signIn(email: string, password: string): Promise<AuthOutcome> {
    const { error } = await this.#client.auth.signInWithPassword({ email: email.trim(), password });
    return authMessage(error);
  }

  async signUp(email: string, password: string): Promise<AuthOutcome> {
    const { data, error } = await this.#client.auth.signUp({ email: email.trim(), password });
    if (error) return authMessage(error);
    // Con la confirmación de correo activa no hay sesión hasta abrir el enlace.
    return data.session
      ? null
      : 'Te enviamos un correo: abre el enlace para activar tu cuenta y luego entra.';
  }

  async signOut(): Promise<void> {
    this.chooseBusiness(null);
    await this.#client.auth.signOut();
  }

  chooseBusiness(id: string | null): void {
    this.#business = id && UUID.test(id) ? id : null;
    if (this.#business) this.#storage.setItem(BUSINESS_KEY, this.#business);
    else this.#storage.removeItem(BUSINESS_KEY);
    this.#notify();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #setUser(id: string | null): void {
    if (id === this.#userId) return;
    this.#userId = id;
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
