import { applyBusinessTheme, Button, Field } from '@/ui';
import { motion, useReducedMotion } from 'framer-motion';
import { useLayoutEffect, useState, type FormEvent } from 'react';
import { asset, readBrand, type Brand } from '../boot/brand';
import { useAuth } from './auth-provider';

const MIN_PASSWORD = 8;

/** Filete doble del menú impreso. */
function DoubleRule({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden className={`flex flex-col gap-[3px] ${className}`}>
      <span className="border-t border-ink" />
      <span className="border-t border-ink" />
    </span>
  );
}

/** Cabecera como la portada de la carta: el logo entre filetes dobles. */
function Masthead({ brand }: { brand: Brand | null }) {
  return (
    <div className="flex flex-col items-center gap-5">
      <DoubleRule className="w-full" />
      {brand?.logo ? (
        <img src={asset(brand.logo)} alt={brand.name} className="h-28 w-auto md:h-32" />
      ) : (
        <span className="font-display text-4xl italic leading-none">
          {brand?.name ?? 'Bienvenido'}
        </span>
      )}
      <DoubleRule className="w-full" />
    </div>
  );
}

/** Entrar o crear cuenta con un nombre de usuario (o correo) y contraseña (Supabase Auth). */
export function LoginScreen() {
  const { auth } = useAuth();
  const [brand] = useState(readBrand);
  const reduceMotion = useReducedMotion();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signup = mode === 'signup';
  const valid = login.trim().length >= 3 && password.length >= (signup ? MIN_PASSWORD : 1);

  useLayoutEffect(() => {
    if (brand) applyBusinessTheme(brand.theme);
  }, [brand]);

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
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 py-10">
      <motion.div
        className="flex flex-col gap-8"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
      >
        <Masthead brand={brand} />

        <header className="flex flex-col items-center gap-1 text-center">
          <h1 className="font-display text-3xl italic leading-tight">
            {signup ? 'Crea tu cuenta' : 'Bienvenido'}
          </h1>
          <p className="text-ink-soft">
            {signup
              ? 'Después escribes el código que te dio el dueño.'
              : 'Entra con tu usuario y contraseña.'}
          </p>
        </header>

        <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
          <Field
            label="Usuario o correo"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            hint={
              signup
                ? 'Sin espacios ni tildes, por ejemplo ana.lopez. También sirve tu correo.'
                : undefined
            }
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
            <p
              role="alert"
              className="border-l-2 border-danger bg-danger-wash px-3 py-2 text-sm font-bold text-danger"
            >
              {message}
            </p>
          )}
          <Button type="submit" className="mt-1 min-h-12 text-base" disabled={!valid || pending}>
            {pending ? 'Un momento…' : signup ? 'Crear cuenta' : 'Entrar'}
          </Button>
        </form>

        <div className="flex flex-col items-center gap-2 border-t border-dotted border-bark pt-5 text-center">
          <span className="text-sm text-ink-soft">
            {signup ? '¿Ya tienes cuenta?' : '¿Es tu primera vez?'}
          </span>
          <button
            type="button"
            className="min-h-11 font-display text-xl italic text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            onClick={() => {
              setMode(signup ? 'signin' : 'signup');
              setMessage(null);
            }}
          >
            {signup ? 'Entrar con mi cuenta' : 'Crear mi cuenta'}
          </button>
        </div>
      </motion.div>
    </main>
  );
}
