import type { TimerReviewView } from '@/contract/timer';
import { Button, MenuHeading } from '@/ui';
import { Link } from 'react-router';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';

/**
 * Sesiones de billar que pasaron la tolerancia sin otro bloque (plan 07): el sistema no cobra
 * el extra por su cuenta; el dueño lo ve, decide con el mesero y lo marca como revisado.
 */
export function BilliardReview() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const { data, error, reload } = useResource('admin:timer-review', (signal) =>
    api.get<TimerReviewView[]>('/api/timer/sessions/review', { signal }),
  );
  const review = useAction(async (sessionId: string) => {
    await api.post(`/api/timer/sessions/${sessionId}/review`);
    reload();
  });
  const when = (iso: string) =>
    new Intl.DateTimeFormat('es-GT', {
      timeZone: business.timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));

  return (
    <section
      aria-labelledby="review-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading
        id="review-title"
        title="Tiempo extra de billar"
        note={
          data
            ? data.length === 0
              ? 'Nada por revisar'
              : `${data.length} por revisar`
            : 'Cargando…'
        }
      />
      <p className="text-sm text-ink-soft">
        Mesas que siguieron jugando más allá de la tolerancia sin pedir otro bloque. El sistema no
        cobra ese tiempo solo: revísalo con el mesero y márcalo como visto.
      </p>
      {error !== undefined && (
        <p role="alert" className="font-bold text-danger">
          {errorMessage(error)}
        </p>
      )}
      <ul className="flex flex-col divide-y divide-sand">
        {(data ?? []).map((s) => (
          <li key={s.sessionId} className="flex items-center gap-3 py-3">
            <div className="flex flex-1 flex-col">
              <span className="font-display text-xl">
                {s.resourceName}: <span className="text-danger">{s.extraMinutes} min de más</span>
              </span>
              <span className="text-sm text-ink-soft">Terminó {when(s.endedAt)}</span>
              <Link
                to={`/tabs/${s.tabId}`}
                className="text-sm font-bold text-accent underline-offset-4 hover:underline"
              >
                Ver la cuenta
              </Link>
            </div>
            <Button
              variant="secondary"
              disabled={review.pending}
              onClick={() => void review.run(s.sessionId)}
            >
              Visto
            </Button>
          </li>
        ))}
      </ul>
      {review.error && (
        <p role="alert" className="font-bold text-danger">
          {review.error}
        </p>
      )}
    </section>
  );
}
