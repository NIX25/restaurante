import type { MyBusinessView } from '@/contract';
import { useState, type FormEvent } from 'react';
import { useAction } from '../api/use-action';
import { useAuth } from '../auth/auth-provider';
import { EntryField, EntryFrame, EntryNotice } from '../auth/entry-ui';

const ROLE_NAMES: Record<string, string> = {
  owner: 'Dueño',
  cashier: 'Caja',
  waiter: 'Mesero',
  kitchen: 'Cocina',
  bar: 'Barra',
};

/** Cuenta nueva sin puesto: entra con el código que le dio el dueño. */
export function RedeemCode({ onDone }: { onDone: () => void }) {
  const { api, auth } = useAuth();
  const [code, setCode] = useState('');
  const redeem = useAction(async () => {
    await api.post('/api/invitations/redeem', { code: code.trim() });
    onDone();
  });
  const valid = code.replace(/[^a-z0-9]/gi, '').length === 10;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) void redeem.run();
  }

  return (
    <EntryFrame
      title="Escribe tu código"
      subtitle="Quien administra el negocio te da un código de 10 letras para ligar tu cuenta a tu puesto."
    >
      <form className="entry__form" onSubmit={submit}>
        <EntryField
          label="Código"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="K7MQ2-XW9PA"
          maxLength={20}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        {redeem.error && <EntryNotice tone="error">{redeem.error}</EntryNotice>}
        <button type="submit" className="entry-btn" disabled={!valid || redeem.pending}>
          {redeem.pending ? 'Verificando…' : 'Entrar al negocio'}
        </button>
        <button
          type="button"
          className="entry-btn entry-btn--secondary"
          onClick={() => void auth.signOut()}
        >
          Salir
        </button>
      </form>
    </EntryFrame>
  );
}

/** Quien trabaja en varios negocios elige uno; se recuerda en este dispositivo. */
export function BusinessPicker({ businesses }: { businesses: MyBusinessView[] }) {
  const { auth } = useAuth();
  return (
    <EntryFrame title="¿Dónde trabajas hoy?" subtitle="Tu cuenta tiene puesto en varios negocios.">
      <ul className="entry-choices">
        {businesses.map((b) => (
          <li key={b.id}>
            <button
              type="button"
              className="entry-choice"
              onClick={() => auth.chooseBusiness(b.id)}
            >
              <span className="entry-choice__name">{b.name}</span>
              <span className="entry-choice__role">{ROLE_NAMES[b.role] ?? b.role}</span>
            </button>
          </li>
        ))}
      </ul>
    </EntryFrame>
  );
}

/** Mientras se sabe quién entra y a qué negocio: la misma esmeralda, sin saltos de color. */
export function EntryLoading() {
  return <EntryFrame title="Un momento…" />;
}

export function EntryUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <EntryFrame
      title="Sin conexión"
      subtitle="Puede ser la red o el servidor. Lo que ya estaba guardado no se pierde."
    >
      <button type="button" className="entry-btn" onClick={onRetry}>
        Reintentar
      </button>
    </EntryFrame>
  );
}

/** Cuenta sin puesto activo en este negocio (la desactivaron o cambió de negocio). */
export function EntryNoRole({ onSignOut }: { onSignOut: () => void }) {
  return (
    <EntryFrame
      title="Sin puesto aquí"
      subtitle="Pide a quien administra el negocio que revise tu puesto o te dé un código nuevo."
    >
      <button type="button" className="entry-btn entry-btn--secondary" onClick={onSignOut}>
        Volver
      </button>
    </EntryFrame>
  );
}
