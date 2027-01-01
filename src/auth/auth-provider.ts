import { createContext, useContext } from 'react';
import type { ApiClient } from '../api/client';
import type { BusinessSelection } from '../data/supabase-api';

/** Resultado de entrar o crear cuenta: null si salió bien, o el mensaje para la pantalla. */
export type AuthOutcome = string | null;

/**
 * Sesión de la persona (Supabase Auth). La app nunca ve contraseñas guardadas: solo el id de la
 * cuenta; el puesto y los permisos los decide la base.
 */
export interface AuthProvider extends BusinessSelection {
  /** Espera a leer la sesión guardada (al abrir la app). */
  ready(): Promise<void>;
  userId(): string | null;
  /** `login`: nombre de usuario (sin correo) o correo. */
  signIn(login: string, password: string): Promise<AuthOutcome>;
  signUp(login: string, password: string): Promise<AuthOutcome>;
  signOut(): Promise<void>;
  /** Negocio elegido por quien trabaja en varios; se recuerda en este dispositivo. */
  chooseBusiness(id: string | null): void;
  /** Avisa cuando cambia la sesión o el negocio elegido. */
  subscribe(listener: () => void): () => void;
}

export interface AuthContextValue {
  auth: AuthProvider;
  api: ApiClient;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthContext');
  return value;
}
