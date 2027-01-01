import { MenuHeading } from '@/ui';
import { Link } from 'react-router';
import { useSession } from '../../boot/contexts';
import { can } from '../../layout/nav';

interface Section {
  path: string;
  title: string;
  about: string;
  permission: string;
  /** Solo si el negocio tiene el módulo activo. */
  module?: string;
}

/** Secciones del dueño (plan 09). Cada una aparece cuando existe y el negocio la usa. */
export const adminSections: readonly Section[] = [
  {
    path: '/negocio/productos',
    title: 'Productos',
    about: 'Precios, productos y combos nuevos, quitar los que ya no se venden.',
    permission: 'core.catalog.manage',
  },
  {
    path: '/negocio/mesas',
    title: 'Mesas y billar',
    about: 'Mesas por zona, agregar o quitar, y la tarifa y bloques del billar.',
    permission: 'orders.tables.manage',
    module: 'orders',
  },
  {
    path: '/negocio/billar',
    title: 'Tiempo extra de billar',
    about: 'Mesas que jugaron más de la cuenta sin pedir otro bloque.',
    permission: 'timer.review',
    module: 'timer',
  },
  {
    path: '/negocio/existencias',
    title: 'Existencias',
    about: 'Bebidas e insumos: compras, mermas, cierre de semana y lista de compras.',
    permission: 'stock.read',
    module: 'stock',
  },
  {
    path: '/negocio/personal',
    title: 'Personal',
    about: 'Quién trabaja y con qué rol.',
    permission: 'core.staff.manage',
  },
  {
    path: '/negocio/gastos',
    title: 'Gastos',
    about: 'Todos los gastos del mes, uno nuevo y sus categorías.',
    permission: 'core.expenses.manage',
  },
  {
    path: '/negocio/reportes',
    title: 'Reportes',
    about: 'Ventas, gastos y lo que queda; jornadas y anulados del mes.',
    permission: 'core.reports.read',
  },
  {
    path: '/negocio/auditoria',
    title: 'Auditoría',
    about: 'Quién anuló, regaló, cambió precios o confirmó cobros.',
    permission: 'core.audit.read',
  },
];

/** Índice de lo que administra el dueño. */
export function BusinessHub() {
  const session = useSession();
  const sections = adminSections.filter(
    (s) => can(session, s.permission) && (!s.module || session.modules.includes(s.module as never)),
  );
  return (
    <section
      aria-labelledby="hub-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <MenuHeading id="hub-title" title="Tu negocio" note={session.business.name} />
      <ul className="flex flex-col">
        {sections.map((s) => (
          <li key={s.path} className="border-b border-sand">
            <Link
              to={s.path}
              className="flex flex-col gap-1 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span className="font-display text-2xl">{s.title}</span>
              <span className="text-sm text-ink-soft">{s.about}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
