import type { MyBusinessView } from '@/contract';
import { Button, Field } from '@/ui';
import { useState, type FormEvent } from 'react';
import { useAction } from '../api/use-action';
import { useAuth } from '../auth/auth-provider';
import { StateScreen } from './screens';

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
    <StateScreen
      title="Escribe tu código"
      action={
        <Button variant="secondary" onClick={() => void auth.signOut()}>
          Salir
        </Button>
      }
    >
      <p>
        Quien administra el negocio te da un código de 10 letras para ligar tu cuenta a tu puesto.
      </p>
      <form className="mt-4 flex flex-col gap-4" onSubmit={submit}>
        <Field
          label="Código"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          placeholder="K7MQ2-XW9PA"
          value={code}
          error={redeem.error ?? undefined}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <Button type="submit" disabled={!valid || redeem.pending}>
          Entrar al negocio
        </Button>
      </form>
    </StateScreen>
  );
}

/** Quien trabaja en varios negocios elige uno; se recuerda en este dispositivo. */
export function BusinessPicker({ businesses }: { businesses: MyBusinessView[] }) {
  const { auth } = useAuth();
  return (
    <StateScreen title="¿Dónde trabajas hoy?">
      <ul className="mt-2 flex flex-col divide-y divide-bark border-y border-bark">
        {businesses.map((b) => (
          <li key={b.id}>
            <button
              type="button"
              onClick={() => auth.chooseBusiness(b.id)}
              className="flex min-h-14 w-full items-baseline justify-between gap-4 px-1 text-left hover:bg-sand/60 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="font-display text-xl">{b.name}</span>
              <span className="text-sm text-ink-soft">{ROLE_NAMES[b.role] ?? b.role}</span>
            </button>
          </li>
        ))}
      </ul>
    </StateScreen>
  );
}
