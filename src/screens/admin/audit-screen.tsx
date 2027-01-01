import type { AuditEntryView, StaffView } from '@/contract';
import { Button, MenuHeading, formatMoney } from '@/ui';
import { useState } from 'react';
import { errorMessage } from '../../api/error-messages';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';
import { localDate } from './month';

/** Cada acción registrada, dicha como la diría el dueño. */
export const actionLabels: Record<string, string> = {
  'cash_closure.closed': 'cerró la jornada',
  'expense.created': 'anotó un gasto',
  'expense.updated': 'corrigió un gasto',
  'item.comped': 'regaló un pedido',
  'item.edited': 'cambió un pedido',
  'item.voided': 'anuló un pedido',
  'payment.confirmed': 'confirmó un cobro',
  'payment.rejected': 'rechazó un cobro',
  'product.price_changed': 'cambió un precio',
  'staff.created': 'agregó a una persona',
  'staff.updated': 'cambió a una persona',
  'timer_resource.updated': 'cambió la tarifa del billar',
};

/** Lo importante de antes y después, sin JSON crudo. */
function describe(entry: AuditEntryView, money: (amount: string) => string): string {
  const pick = (v: unknown, key: string) =>
    v && typeof v === 'object' && key in v ? String((v as Record<string, unknown>)[key]) : null;
  const reason = pick(entry.after, 'reason');
  const price = pick(entry.after, 'price') ?? pick(entry.after, 'hourlyRate');
  const before = pick(entry.before, 'price') ?? pick(entry.before, 'hourlyRate');
  if (price && before) return `de ${money(before)} a ${money(price)}`;
  if (reason) return `Motivo: ${reason}`;
  return '';
}

/** Auditoría (plan 09): quién hizo qué y cuándo, de los últimos días. */
export function AuditScreen() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const [days, setDays] = useState(7);
  const to = localDate(new Date(), business.timezone);
  const from = localDate(new Date(Date.now() - (days - 1) * 86_400_000), business.timezone);
  const log = useResource(`audit:${days}`, (signal) =>
    api.get<AuditEntryView[]>(`/api/core/audit-log?from=${from}&to=${to}`, { signal }),
  );
  const staff = useResource('admin:staff', (signal) =>
    api.get<StaffView[]>('/api/core/staff', { signal }),
  );
  const money = (amount: string) => formatMoney(amount, business.currency);
  const who = (id: string) => staff.data?.find((s) => s.id === id)?.name ?? 'Alguien';
  const when = (iso: string) =>
    new Intl.DateTimeFormat('es-GT', {
      timeZone: business.timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));

  return (
    <section
      aria-labelledby="audit-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading id="audit-title" title="Auditoría" note={`Últimos ${days} días`} />
      <div role="group" aria-label="Periodo" className="grid grid-cols-3 gap-2">
        {[1, 7, 30].map((d) => (
          <Button key={d} variant={d === days ? 'primary' : 'secondary'} onClick={() => setDays(d)}>
            {d === 1 ? 'Hoy' : `${d} días`}
          </Button>
        ))}
      </div>
      {log.error !== undefined && (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(log.error)}
        </p>
      )}
      {log.data?.length === 0 && <p className="text-ink-soft">Nada registrado en este periodo.</p>}
      <ul className="flex flex-col divide-y divide-sand">
        {(log.data ?? []).map((e) => (
          <li key={e.id} className="flex flex-col py-2">
            <span>
              <span className="font-bold">{who(e.staffId)}</span>{' '}
              {actionLabels[e.action] ?? e.action}
            </span>
            <span className="text-sm text-ink-soft">{when(e.createdAt)}</span>
            {describe(e, money) && <span className="text-sm">{describe(e, money)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
