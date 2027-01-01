import type { PaymentView, TabDetailView } from '@/contract';
import {
  Button,
  MenuHeading,
  PriceLine,
  StatusChip,
  ThumbBar,
  ThumbButton,
  formatMoney,
} from '@/ui';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { errorMessage } from '../../api/error-messages';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { coreSettings } from '../../boot/core-settings';
import { BackLink } from '../../layout/BackLink';
import { activeWebModules } from '../../modules/registry';
import { can, canCharge } from '../../layout/nav';
import { useNow } from '../use-now';
import { ItemEditor } from './item-editor';
import { useTabLabel } from './tab-label';
import { comboParts, editMinutesLeft, isVoided, tabLines } from './tab-lines';
import { useOnChange } from '../../realtime/realtime';

const methodLabel: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
};

function PaymentLine({ payment, currency }: { payment: PaymentView; currency: string }) {
  const surcharge =
    payment.surcharge !== '0.00' ? ` (+${formatMoney(payment.surcharge, currency)} recargo)` : '';
  return (
    <li className="flex items-center justify-between gap-3 py-1 text-sm">
      <span className="flex items-center gap-2">
        {methodLabel[payment.method] ?? payment.method}
        {payment.status === 'pending' && <StatusChip status="pending" label="Por confirmar" />}
        {payment.rejection && (
          <StatusChip status="voided" label={`Rechazado: ${payment.rejection.reason}`} />
        )}
      </span>
      <span className={`tabular-nums ${payment.rejection ? 'text-ink-soft line-through' : ''}`}>
        {formatMoney(payment.amount, currency)}
        <span className="text-ink-soft">{surcharge}</span>
      </span>
    </li>
  );
}

export function TabDetail() {
  const { id = '' } = useParams();
  const fallbackLabel = useTabLabel();
  const navigate = useNavigate();
  const { api } = useAuth();
  const { business } = useBusiness();
  const session = useSession();
  const { editWindowMinutes } = coreSettings(session);
  const now = useNow(15_000);
  const [editing, setEditing] = useState<string | null>(null);
  const {
    data: tab,
    error,
    reload,
  } = useResource(`tab:${id}`, (signal) =>
    api.get<TabDetailView>(`/api/core/tabs/${encodeURIComponent(id)}`, { signal }),
  );
  useOnChange(['tabs', 'prep', 'timer'], reload);
  const money = (amount: string) => formatMoney(amount, business.currency);
  const canModify = can(session, 'core.items.modify');
  const canEditInWindow = can(session, 'core.items.edit_in_window');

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

  const open = tab.status === 'open';
  const label = tab.label ?? fallbackLabel;
  const opened = new Intl.DateTimeFormat('es-GT', {
    timeZone: business.timezone,
    timeStyle: 'short',
  }).format(new Date(tab.openedAt));
  const lines = tabLines(tab.items);

  return (
    <section
      aria-labelledby="tab-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      {tab.tableId && session.modules.includes('orders') ? (
        <BackLink to="/mesas" label="Mesas" />
      ) : (
        <BackLink to="/tabs" label="Cuentas" />
      )}
      <MenuHeading
        id="tab-title"
        title={label}
        note={open ? `Abierta a las ${opened}` : 'Cerrada'}
      />

      {lines.length === 0 && tab.charges.length === 0 ? (
        <p className="py-6 text-center font-display text-xl italic text-ink-soft">
          Todavía sin pedidos.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {lines.map((line) => {
            const { item } = line;
            const voided = isVoided(item);
            const left = editMinutesLeft(item, editWindowMinutes, now);
            const editable = open && !voided && (canModify || (canEditInWindow && left > 0));
            const notes = [
              comboParts(line),
              item.note,
              item.status === 'delivered' && !item.void ? 'Listo' : null,
              item.void ? `Anulado: ${item.void.reason}` : null,
            ].filter((n): n is string => Boolean(n));
            const detail =
              notes.length > 0 ? (
                <>
                  {notes.map((n) => (
                    <span key={n} className="block">
                      {n}
                    </span>
                  ))}
                </>
              ) : null;
            const row = (
              <PriceLine
                name={
                  item.quantity > 1 ? `${item.quantity} × ${item.productName}` : item.productName
                }
                price={money(item.lineTotal)}
                voided={voided}
                {...(detail ? { detail } : {})}
              />
            );
            return (
              <li key={item.id} className="flex flex-col gap-2 py-1">
                {editable ? (
                  <button
                    type="button"
                    aria-expanded={editing === item.id}
                    onClick={() => setEditing(editing === item.id ? null : item.id)}
                    className="w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {row}
                  </button>
                ) : (
                  row
                )}
                {editing === item.id && editable && (
                  <ItemEditor
                    item={item}
                    minutesLeft={canModify ? null : left}
                    onDone={() => {
                      setEditing(null);
                      reload();
                    }}
                  />
                )}
              </li>
            );
          })}
          {tab.charges.map((charge) => (
            <li key={`${charge.source}:${charge.occurredAt}`} className="py-1">
              <PriceLine name={charge.description} price={money(charge.amount)} />
            </li>
          ))}
        </ul>
      )}

      {activeWebModules(session.modules).map((m) =>
        m.TabPanel ? <m.TabPanel key={m.id} tab={tab} onChange={reload} /> : null,
      )}

      {tab.payments.length > 0 && (
        <section aria-label="Pagos" className="border-t border-sand pt-3">
          <h2 className="font-display text-lg italic">Pagos</h2>
          <ul>
            {tab.payments.map((p) => (
              <PaymentLine key={p.id} payment={p} currency={business.currency} />
            ))}
          </ul>
        </section>
      )}

      <dl className="flex flex-col gap-1 border-t-2 border-ink pt-3">
        <div className="flex justify-between text-ink-soft">
          <dt>Total</dt>
          <dd className="tabular-nums">{money(tab.total)}</dd>
        </div>
        <div className="flex justify-between text-ink-soft">
          <dt>Pagado</dt>
          <dd className="tabular-nums">{money(tab.paid)}</dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="font-display text-2xl italic">
            {tab.balance.startsWith('-') ? 'Saldo a favor' : 'Por cobrar'}
          </dt>
          <dd className="font-display text-3xl font-semibold tabular-nums text-accent">
            {money(tab.balance.replace(/^-/, ''))}
          </dd>
        </div>
      </dl>

      {open && (can(session, 'core.items.add') || canCharge(session)) && (
        <ThumbBar>
          {can(session, 'core.items.add') && (
            <ThumbButton
              strong={!canCharge(session)}
              onClick={() => navigate('agregar', { state: { label } })}
            >
              Agregar
            </ThumbButton>
          )}
          {canCharge(session) &&
            (can(session, 'core.payments.manage') || tab.balance !== '0.00') && (
              <ThumbButton strong onClick={() => navigate('cobrar', { state: { label } })}>
                {tab.balance.startsWith('-') || tab.balance === '0.00' ? 'Cerrar cuenta' : 'Cobrar'}
              </ThumbButton>
            )}
        </ThumbBar>
      )}
    </section>
  );
}
