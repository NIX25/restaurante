import { useState, type FormEvent } from 'react';
import { useAuth } from './auth-provider';
import { EntryField, EntryFrame, EntryNotice } from './entry-ui';

const MIN_PASSWORD = 8;

/**
 * Entrar o crear cuenta con un nombre de usuario (o correo) y contraseña. Es de la plataforma, no
 * de un negocio: cada persona ve la marca de su negocio después de entrar.
 */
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
    if (outcome && !signup) setPassword('');
    setMessage(outcome);
  }

  return (
    <EntryFrame
      title={signup ? 'Crea tu cuenta' : 'Inicia sesión'}
      subtitle={
        signup
          ? 'Después escribes el código que te dio tu negocio.'
          : 'Un solo acceso para todo tu negocio.'
      }
    >
      <form className="entry__form" onSubmit={(e) => void submit(e)} noValidate>
        <EntryField
          label="Usuario o correo"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={80}
          hint={
            signup
              ? 'Sin espacios ni tildes, por ejemplo ana.lopez. También sirve tu correo.'
              : undefined
          }
          value={login}
          onChange={(e) => setLogin(e.target.value)}
        />
        <EntryField
          label="Contraseña"
          type="password"
          autoComplete={signup ? 'new-password' : 'current-password'}
          maxLength={256}
          hint={signup ? `Al menos ${MIN_PASSWORD} caracteres.` : undefined}
          aria-invalid={message !== null && !signup}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {message && <EntryNotice tone="error">{message}</EntryNotice>}
        <button type="submit" className="entry-btn" disabled={!valid || pending}>
          {pending ? 'Verificando…' : signup ? 'Crear cuenta' : 'Entrar'}
        </button>
      </form>
      <div className="entry__switch">
        {signup ? '¿Ya tienes cuenta? ' : '¿Es tu primera vez? '}
        <button
          type="button"
          className="entry-link"
          onClick={() => {
            setMode(signup ? 'signin' : 'signup');
            setMessage(null);
          }}
        >
          {signup ? 'Entrar' : 'Crear mi cuenta'}
        </button>
      </div>
    </EntryFrame>
  );
}
