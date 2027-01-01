import { useNow } from '../../screens/use-now';
import { clock, countdown } from './countdown';
import { useTimer } from './timer-context';

/**
 * Dentro del cuadro de una mesa de billar: el contador mientras corre; al vencer, un filete
 * `danger` alrededor del cuadro y la banda "Vencido" (forma + texto, nunca solo color).
 */
export function TimerTableSlot({ tableId }: { tableId: string }) {
  const { board, skewMs } = useTimer();
  const now = useNow(1000) + skewMs;
  const resource = board?.resources.find((r) => r.tableId === tableId);
  if (!resource?.session) return null;
  const state = countdown(resource.session.endsAt, now, resource.graceMinutes);
  if (state.state === 'running') {
    return (
      <span className="text-xs font-bold tabular-nums text-accent-soft">
        Quedan {clock(state.secondsLeft)}
      </span>
    );
  }
  if (state.state === 'overdue') {
    return (
      <>
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-md ring-4 ring-danger"
        />
        <span className="-mx-2.5 -mb-2.5 mt-1 flex items-center gap-1 rounded-b-md bg-danger px-2.5 py-1 text-xs font-bold text-paper">
          <svg aria-hidden viewBox="0 0 10 10" className="size-2.5" fill="currentColor">
            <path d="M5 1l4.5 8h-9z" />
          </svg>
          Vencido +{state.minutesOver} min
        </span>
      </>
    );
  }
  return null;
}
