import type { TabDetailView } from '@/contract';
import { formatCents, toCents } from '@/domain/money';
import { blockAmountCents } from '@/domain/timeline';
import type { TimerResourceView } from '@/contract/timer';
import { Button, formatMoney } from '@/ui';
import { useAction } from '../../api/use-action';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { can } from '../../layout/nav';
import { useNow } from '../../screens/use-now';
import { clock, countdown, duration } from './countdown';
import { useTimer } from './timer-context';

/** Misma regla que el servidor (plan 07); el monto real lo guarda la API. */
const preview = (rate: string, minutes: number) =>
  formatCents(blockAmountCents(toCents(rate), minutes));

const blockName = (minutes: number) =>
  minutes === 30 ? 'Media hora' : minutes === 60 ? 'Una hora' : duration(minutes);

/** Recurso de esta cuenta: el de su mesa, o el que ya tiene una sesión con ella. */
function resourceOf(resources: readonly TimerResourceView[], tab: TabDetailView) {
  return (
    resources.find((r) => r.session?.tabId === tab.id) ??
    resources.find((r) => r.tableId !== null && r.tableId === tab.tableId)
  );
}

/** Panel de billar en el detalle de la cuenta: iniciar, sumar, usar el combo, terminar. */
export function TimerTabPanel({ tab, onChange }: { tab: TabDetailView; onChange: () => void }) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const session = useSession();
  const { board, skewMs, reload } = useTimer();
  const now = useNow(1000) + skewMs;
  const resource = board ? resourceOf(board.resources, tab) : undefined;
  const credits = board?.credits.filter((c) => c.tabId === tab.id) ?? [];
  const refresh = () => {
    reload();
    onChange();
  };
  const add = useAction(async (body: { minutes: number } | { creditId: string }) => {
    await api.post(`/api/timer/resources/${resource?.id}/blocks`, { tabId: tab.id, ...body });
    refresh();
  });
  const end = useAction(async (sessionId: string) => {
    await api.post(`/api/timer/sessions/${sessionId}/end`);
    refresh();
  });

  if (!resource || tab.status !== 'open') return null;
  const own = resource.session?.tabId === tab.id ? resource.session : null;
  const busy = resource.session !== null && !own;
  const state = countdown(own?.endsAt ?? null, now, resource.graceMinutes);
  const canUse = can(session, 'timer.use');
  const pending = add.pending || end.pending;

  return (
    <section
      aria-labelledby="timer-title"
      className={`flex flex-col gap-3 border-t-2 pt-3 pb-1 ${state.state === 'overdue' ? 'border-danger' : 'border-ink'}`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="timer-title" className="font-display text-2xl italic">
          {resource.name}
        </h2>
        <span className="text-sm text-ink-soft">
          {formatMoney(resource.hourlyRate, business.currency)} la hora
        </span>
      </div>

      {busy ? (
        <p className="text-ink-soft">Está en uso con otra cuenta.</p>
      ) : state.state === 'running' ? (
        <p className="flex items-baseline justify-between">
          <span className="text-ink-soft">Quedan</span>
          <span className="font-display text-4xl font-semibold tabular-nums">
            {clock(state.secondsLeft)}
          </span>
        </p>
      ) : state.state === 'overdue' ? (
        <p role="status" className="flex flex-col gap-1 bg-danger-wash p-3">
          <span className="font-display text-3xl font-semibold text-danger">
            Vencido hace {state.minutesOver} min
          </span>
          <span className="text-sm text-ink">
            {state.beyondGrace
              ? `Pasó la tolerancia de ${resource.graceMinutes} min: si terminan ahora, el dueño lo revisa.`
              : `Tolerancia de ${resource.graceMinutes} min. Pide otro bloque o termina la sesión.`}
          </span>
        </p>
      ) : (
        <p className="text-ink-soft">Sin tiempo corriendo.</p>
      )}

      {canUse && !busy && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            {resource.blockMinutes.map((minutes) => (
              <Button
                key={minutes}
                variant={own ? 'secondary' : 'primary'}
                disabled={pending}
                onClick={() => void add.run({ minutes })}
              >
                <span className="flex flex-col leading-tight">
                  <span>{own ? `+ ${blockName(minutes)}` : blockName(minutes)}</span>
                  <span className="text-sm font-normal">
                    {formatMoney(preview(resource.hourlyRate, minutes), business.currency)}
                  </span>
                </span>
              </Button>
            ))}
          </div>
          {credits.map((credit) => (
            <Button
              key={credit.id}
              variant="secondary"
              disabled={pending}
              onClick={() => void add.run({ creditId: credit.id })}
            >
              Usar {duration(credit.minutes)} del combo
            </Button>
          ))}
          {own && (
            <Button variant="quiet" disabled={pending} onClick={() => void end.run(own.id)}>
              {end.pending ? 'Terminando…' : 'Terminar sesión'}
            </Button>
          )}
        </div>
      )}
      {(add.error ?? end.error) && (
        <p role="alert" className="font-bold text-danger">
          {add.error ?? end.error}
        </p>
      )}
    </section>
  );
}
