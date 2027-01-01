import type { AuthError, SupabaseClient } from '@supabase/supabase-js';
import type { AuthOutcome, AuthProvider } from './auth-provider';
import { toIdentity } from './identity';

const BUSINESS_KEY = 'restaurante.business';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mensajes para la pantalla. Al entrar, nunca se dice si la cuenta existe. Al crear cuenta, un fallo
 * que no es de la persona (configuración, servidor) se dice como tal, con su código para soporte.
 */
export function authMessage(
  error: AuthError | null,
  mode: 'signin' | 'signup' = 'signin',
): AuthOutcome {
  if (!error) return null;
  if (error.status === 429 || error.code === 'over_request_rate_limit') {
    return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  }
  if (error.code === 'weak_password')
    return 'La contraseña es muy corta: usa al menos 8 caracteres.';
  if (error.code === 'user_already_exists' || error.code === 'email_exists') {
    return 'Ese usuario o correo ya tiene cuenta. Si es tuya, entra con tu contraseña; si no, elige otro.';
  }
  if (error.status === 0 || error.name === 'AuthRetryableFetchError') {
    return 'No hay conexión. Revisa la red y vuelve a intentar.';
  }
  if (error.code === 'email_address_invalid') {
    return 'Ese usuario no se puede usar. Prueba con otro (solo letras, números y . - _).';
  }
  if (mode === 'signup' || (error.status ?? 0) >= 500) {
    return `No se pudo crear la cuenta por un problema del servidor. Avisa a quien administra la app (código: ${error.code ?? error.status ?? 'desconocido'}).`;
  }
  return 'Usuario o contraseña incorrectos.';
}

export class SupabaseAuth implements AuthProvider {
  readonly #client: SupabaseClient;
  readonly #storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  readonly #listeners = new Set<() => void>();
  readonly #ready: Promise<void>;
  #userId: string | null = null;
  /** Negocio elegido por la cuenta que está dentro; se guarda por cuenta, nunca se hereda de otra. */
  #business: string | null = null;

  constructor(
    client: SupabaseClient,
    storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
  ) {
    this.#client = client;
    this.#storage = storage;
    // Versión anterior: un solo negocio guardado para todas las cuentas del dispositivo.
    storage.removeItem(BUSINESS_KEY);
    this.#ready = client.auth
      .getSession()
      .then(({ data }) => this.#setUser(data.session?.user.id ?? null));
    client.auth.onAuthStateChange((_event, session) => this.#setUser(session?.user.id ?? null));
  }

  ready = (): Promise<void> => this.#ready;
  userId = (): string | null => this.#userId;
  current = (): string | null => this.#business;

  /** `login`: nombre de usuario o correo. */
  async signIn(login: string, password: string): Promise<AuthOutcome> {
    const identity = toIdentity(login);
    if (!identity.ok) return identity.message;
    const { error } = await this.#client.auth.signInWithPassword({
      email: identity.email,
      password,
    });
    return authMessage(error);
  }

  async signUp(login: string, password: string): Promise<AuthOutcome> {
    const identity = toIdentity(login);
    if (!identity.ok) return identity.message;
    const { data, error } = await this.#client.auth.signUp({ email: identity.email, password });
    if (error) return authMessage(error, 'signup');
    if (data.session) return null;
    // Sin sesión = el proyecto exige confirmar por correo; un usuario sin correo nunca podría.
    return identity.kind === 'email'
      ? 'Te enviamos un correo: abre el enlace para activar tu cuenta y luego entra.'
      : 'La cuenta no se pudo activar sin correo. Pide al dueño que revise la configuración.';
  }

  /** Primero se cierra la sesión: así ninguna pantalla de esa cuenta vuelve a elegir su negocio. */
  async signOut(): Promise<void> {
    await this.#client.auth.signOut();
    this.#setUser(null);
  }

  chooseBusiness(id: string | null): void {
    if (!this.#userId) return;
    const next = id && UUID.test(id) ? id : null;
    if (next === this.#business) return;
    this.#business = next;
    const key = `${BUSINESS_KEY}.${this.#userId}`;
    if (next) this.#storage.setItem(key, next);
    else this.#storage.removeItem(key);
    this.#notify();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #setUser(id: string | null): void {
    if (id === this.#userId) return;
    this.#userId = id;
    const saved = id ? this.#storage.getItem(`${BUSINESS_KEY}.${id}`) : null;
    this.#business = saved && UUID.test(saved) ? saved : null;
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
