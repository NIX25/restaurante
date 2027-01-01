import { Button, Field } from '@/ui';
import { useState, type FormEvent } from 'react';
import { StateScreen } from '../boot/screens';
import { useAuth } from './auth-provider';

const MIN_PASSWORD = 8;

/** Entrar o crear cuenta con un nombre de usuario (o correo) y contraseña (Supabase Auth). */
export function LoginScreen() {
  const { auth } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signup = mode === 'signup';
  const valid = login.trim().length >= 3 && password.length >= (signup ? MIN_PASSWORD : 1);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || pending) return;
    setPending(true);
    setMessage(null);
    const outcome = signup
      ? await auth.signUp(login, password)
      : await auth.signIn(login, password);
    setPending(false);
    setMessage(outcome);
  }

  return (
    <StateScreen title={signup ? 'Crea tu cuenta' : 'Inicia sesión'}>
      <form className="mt-2 flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label="Usuario o correo"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          hint={signup ? 'Un usuario sin espacios ni tildes (ana.lopez) o tu correo.' : undefined}
          value={login}
          onChange={(e) => setLogin(e.target.value)}
        />
        <Field
          label="Contraseña"
          type="password"
          autoComplete={signup ? 'new-password' : 'current-password'}
          hint={signup ? `Al menos ${MIN_PASSWORD} caracteres.` : undefined}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {message && (
          <p role="alert" className="font-bold text-ink">
            {message}
          </p>
        )}
        <Button type="submit" disabled={!valid || pending}>
          {signup ? 'Crear cuenta' : 'Entrar'}
        </Button>
        <button
          type="button"
          className="min-h-11 font-bold text-accent underline-offset-4 hover:underline"
          onClick={() => {
            setMode(signup ? 'signin' : 'signup');
            setMessage(null);
          }}
        >
          {signup ? 'Ya tengo cuenta' : 'Es mi primera vez: crear cuenta'}
        </button>
      </form>
    </StateScreen>
  );
}
