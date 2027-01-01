import { motion, useReducedMotion } from 'framer-motion';
import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { asset } from '../boot/asset';
import './entry.css';

/** La gema de la plataforma (el mismo logo del SSO). */
function Gem() {
  return (
    <div
      className="entry__gem"
      aria-hidden
      style={{ ['--gem-stroke' as string]: `url(${asset('/brand/plataforma/logo-trazo.png')})` }}
    >
      <div className="entry__gem-glow" />
      <img
        className="entry__gem-img"
        src={asset('/brand/plataforma/logo-color.png')}
        alt=""
        draggable={false}
      />
      <div className="entry__gem-stroke" />
    </div>
  );
}

/** Fondo de gema y la tarjeta centrada; en el teléfono la tarjeta se funde con el fondo. */
export function EntryFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <main className="entry">
      <div className="entry__facets" aria-hidden />
      <motion.section
        className="entry__card"
        initial={reduceMotion ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      >
        <Gem />
        <header className="entry__header">
          <h1 className="entry__title">{title}</h1>
          {subtitle && <p className="entry__subtitle">{subtitle}</p>}
        </header>
        {children}
      </motion.section>
    </main>
  );
}

interface EntryFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'> {
  label: string;
  hint?: ReactNode;
}

/** Etiqueta siempre visible; la contraseña se puede mostrar para revisar lo escrito. */
export function EntryField({ label, hint, type = 'text', ...rest }: EntryFieldProps) {
  const id = useId();
  const password = type === 'password';
  const [visible, setVisible] = useState(false);
  return (
    <div className="entry-field">
      <label htmlFor={id} className="entry-field__label">
        {label}
      </label>
      <div className="entry-field__box">
        <input
          id={id}
          type={password && visible ? 'text' : type}
          className={`entry-input${password ? ' entry-input--reveal' : ''}`}
          aria-describedby={hint ? `${id}-hint` : undefined}
          {...(password ? { autoCapitalize: 'none', spellCheck: false } : {})}
          {...rest}
        />
        {password && (
          <button
            type="button"
            className="entry-field__reveal"
            aria-pressed={visible}
            onClick={() => setVisible((v) => !v)}
          >
            {visible ? 'Ocultar' : 'Mostrar'}
          </button>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="entry-field__hint">
          {hint}
        </p>
      )}
    </div>
  );
}

export function EntryNotice({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`entry-notice entry-notice--${tone}`}
    >
      {children}
    </div>
  );
}
