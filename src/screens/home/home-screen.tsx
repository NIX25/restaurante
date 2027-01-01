import { MenuHeading } from '@/ui';
import { Link } from 'react-router';
import { useSession } from '../../boot/contexts';
import { NoScreensYet } from '../../boot/screens';
import { navEntries } from '../../layout/nav';
import { entryHint, firstName, greeting } from './welcome';

/** `/`: bienvenida con las pestañas del rol, que también están en la barra. */
export function HomeScreen() {
  const session = useSession();
  const entries = navEntries(session);
  if (entries.length === 0) return <NoScreensYet />;
  const name = firstName(session.staff.name);

  return (
    <section
      aria-labelledby="home-title"
      className="mx-auto flex w-full max-w-md flex-col gap-4 md:pt-6"
    >
      <MenuHeading
        id="home-title"
        title={
          name ? `${greeting(new Date().getHours())}, ${name}` : greeting(new Date().getHours())
        }
        note={entries.length > 1 ? '¿Por dónde empiezas?' : undefined}
      />
      <ul className="flex flex-col border-t border-sand">
        {entries.map((entry) => {
          const hint = entryHint(entry.href);
          return (
            <li key={entry.href} className="border-b border-sand">
              <Link
                to={entry.href}
                className="flex min-h-16 flex-col justify-center gap-0.5 py-3 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="font-display text-2xl italic leading-tight">{entry.label}</span>
                {hint && <span className="text-sm text-ink-soft">{hint}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
