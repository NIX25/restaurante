import type { PaymentView, TabDetailView, TabView } from '@/contract';
import { Button, Field, MenuHeading, PriceLine, ThumbBar, ThumbButton, formatMoney } from '@/ui';
import { useState } from 'react';
import { useParams } from 'react-router';
import { BackLink } from '../../layout/BackLink';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { coreSettings } from '../../boot/core-settings';
import { can } from '../../layout/nav';
import { useTabLabel } from '../tab/tab-label';
import {
  changeDue,
  exceeds,
  isPositive,
  parseMoneyInput,
  plus,
  surchargePreview,
} from './money-input';
import { useOnChange } from '../../realtime/realtime';

type Method = 'cash' | 'card' | 'transfer';

const methods: { id: Method; label: string }[] = [
  { id: 'cash', label: 'Efectivo' },
  { id: 'card', label: 'Tarjeta' },
  { id: 'transfer', label: 'Transferencia' },
];

/** Cobro (caja, plan 05 8b). Monto por defecto: el saldo. El recargo y el saldo nuevo los da el servidor. */
export function ChargeTab() {
  const { id = '' } = useParams();
  const fallbackLabel = useTabLabel();
  const { api } = useAuth();
  const { business } = useBusiness();
  const session = useSession();
  const { cardSurcharge } = coreSettings(session);
  const money = (amount: string) => formatMoney(amount, business.currency);
  const tabPath = `/tabs/${encodeURIComponent(id)}`;
  const {
    data: tab,
    error,
    reload,
  } = useResource(`tab:${id}`, (signal) =>
    api.get<TabDetailView>(`/api/core/tabs/${encodeURIComponent(id)}`, { signal }),
  );

  useOnChange(['tabs'], reload);
  const [method, setMethod] = useState<Method>('cash');
  const [amountRaw, setAmountRaw] = useState<string | null>(null);
  const [receivedRaw, setReceivedRaw] = useState('');
  const [pendingTransfer, setPendingTransfer] = useState(false);
  const [reference, setReference] = useState('');
  const [last, setLast] = useState<{ payment: PaymentView; tab: TabView } | null>(null);

  const pay = useAction(async (amount: string) => {
    const result = await api.post<{ payment: PaymentView; tab: TabView }>(
      `/api/core/tabs/${encodeURIComponent(id)}/payments`,
      {
        amount,
        method,
        ...(method === 'transfer' && pendingTransfer ? { status: 'pending' } : {}),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
      },
    );
    setLast(result);
    setAmountRaw(null);
    setReceivedRaw('');
    setReference('');
    setPendingTransfer(false);
    reload();
  });
  const close = useAction(async () => {
    await api.post(`/api/core/tabs/${encodeURIComponent(id)}/close`);
    reload();
  });

  if (error) {
    return (
      <div
        role="alert"
        className="mx-auto flex w-full max-w-2xl flex-col items-start gap-3 bg-danger-wash p-4"
      >
        <p className="font-bold text-danger">{errorMessage(error)}</p>
        <Button variant="secondary" onClick={reload}>
          Reintentar
        </Button>
      </div>
    );
  }
  if (!tab) {
    return (
      <p aria-busy="true" className="text-ink-soft">
        Cargando cuenta…
      </p>
    );
  }

  const label = tab.label ?? fallbackLabel;
  const balance = tab.balance.startsWith('-') ? '0.00' : tab.balance;
  const amountText = amountRaw ?? balance;
  const amount = parseMoneyInput(amountText);
  const amountError =
    amountText.trim() === ''
      ? undefined
      : !amount || !isPositive(amount)
        ? 'Escribe un monto como 35 o 35.50.'
        : exceeds(amount, balance)
          ? `No puede pasar del saldo (${money(balance)}).`
          : undefined;
  const received = parseMoneyInput(receivedRaw);
  const change = amount && received ? changeDue(received, amount) : null;
  const surcharge = amount && method === 'card' ? surchargePreview(amount, cardSurcharge) : null;
  const desk = can(session, 'core.payments.manage');
  const canPay = tab.status === 'open' && amount !== null && !amountError && isPositive(balance);
  const settled = tab.status === 'open' && !isPositive(balance);

  return (
    <section
      aria-labelledby="charge-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to={tabPath} label={label} state={{ label }} />
      <MenuHeading
        id="charge-title"
        title={`Cobrar ${label}`}
        note={`Por cobrar ${money(balance)}`}
      />

      {last && (
        <p role="status" className="border-l-2 border-ok bg-sand/60 p-3">
          Cobrado {money(last.payment.amount)}
          {last.payment.surcharge !== '0.00' && ` + ${money(last.payment.surcharge)} de recargo`}
          {last.payment.status === 'pending'
            ? desk
              ? ' (transferencia por confirmar)'
              : ' (queda por confirmar en caja)'
            : ''}
          . Saldo: <strong className="tabular-nums">{money(last.tab.balance)}</strong>
        </p>
      )}

      {tab.status !== 'open' ? (
        <p className="font-display text-xl italic text-ink-soft">Esta cuenta ya está cerrada.</p>
      ) : settled ? (
        <div className="flex flex-col items-start gap-3">
          <p className="font-display text-xl italic">La cuenta está saldada.</p>
          {!desk && <p className="text-ink-soft">La caja la cierra cuando confirme los cobros.</p>}
          {close.error && (
            <p role="alert" className="font-bold text-danger">
              {close.error}
            </p>
          )}
        </div>
      ) : (
        <form
          id="charge-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canPay && amount) void pay.run(amount);
          }}
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-bold">Forma de pago</legend>
            <div className="grid grid-cols-3 gap-2">
              {methods.map((m) => (
                <label
                  key={m.id}
                  className={
                    'flex min-h-12 cursor-pointer items-center justify-center rounded-md border text-sm font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ' +
                    (method === m.id
                      ? 'border-accent bg-accent text-paper'
                      : 'border-bark text-ink')
                  }
                >
                  <input
                    type="radio"
                    name="method"
                    value={m.id}
                    checked={method === m.id}
                    onChange={() => setMethod(m.id)}
                    className="sr-only"
                  />
                  {m.label}
                </label>
              ))}
            </div>
          </fieldset>

          <Field
            label="Monto a la cuenta"
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountRaw(e.target.value)}
            error={amountError}
          />

          {method === 'cash' && (
            <Field
              label="Recibido (opcional, para el vuelto)"
              inputMode="decimal"
              value={receivedRaw}
              onChange={(e) => setReceivedRaw(e.target.value)}
              hint={
                received && amount
                  ? change
                    ? `Vuelto: ${money(change)}`
                    : 'Lo recibido no alcanza.'
                  : undefined
              }
            />
          )}

          {method === 'card' && surcharge && amount && (
            <div className="flex flex-col gap-1">
              <PriceLine name="Recargo de tarjeta" price={money(surcharge)} />
              <PriceLine
                name="Total a pasar en la terminal"
                price={money(plus(amount, surcharge))}
              />
              <p className="text-sm text-ink-soft">
                El recargo no se suma a la cuenta: se guarda aparte.
              </p>
            </div>
          )}

          {!desk && (
            <p className="border-l-2 border-accent bg-sand/60 p-3 text-sm">
              El cobro queda por confirmar hasta que entregues el dinero o el voucher en caja.
            </p>
          )}

          {method === 'transfer' && (
            <>
              {desk && (
                <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
                  <input
                    type="checkbox"
                    checked={pendingTransfer}
                    onChange={(e) => setPendingTransfer(e.target.checked)}
                    className="size-5 accent-accent"
                  />
                  Aún no llega: dejarla por confirmar
                </label>
              )}
              <Field
                label="Referencia (opcional)"
                value={reference}
                maxLength={80}
                onChange={(e) => setReference(e.target.value)}
              />
            </>
          )}

          {pay.error && (
            <p role="alert" className="font-bold text-danger">
              {pay.error}
            </p>
          )}
        </form>
      )}

      <ThumbBar>
        {settled && desk ? (
          <ThumbButton strong onClick={() => void close.run()} disabled={close.pending}>
            {close.pending ? 'Cerrando…' : 'Cerrar cuenta'}
          </ThumbButton>
        ) : (
          tab.status === 'open' && (
            <ThumbButton strong type="submit" form="charge-form" disabled={!canPay || pay.pending}>
              {pay.pending
                ? 'Cobrando…'
                : amount && !amountError
                  ? `Cobrar ${money(surcharge ? plus(amount, surcharge) : amount)}`
                  : 'Cobrar'}
            </ThumbButton>
          )
        )}
      </ThumbBar>
    </section>
  );
}
