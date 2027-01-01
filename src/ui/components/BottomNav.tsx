import type { ComponentType, ReactNode } from 'react';

export interface NavItem {
  href: string;
  label: string;
  active: boolean;
  icon?: ReactNode;
}

export interface NavLinkProps {
  href: string;
  className: string;
  'aria-current'?: 'page';
  children: ReactNode;
}

export interface BottomNavProps {
  items: readonly NavItem[];
  /** Enlace del router de la app; este paquete no depende de ninguno. */
  link: ComponentType<NavLinkProps>;
  /** `bar`: barra inferior (celular). `top`: pestañas del encabezado (tablet y computadora). */
  layout?: 'bar' | 'top';
}

/** Navegacion principal de 3 a 5 entradas; la activa lleva filete de acento y `aria-current`. */
export function BottomNav({ items, link: Link, layout = 'bar' }: BottomNavProps) {
  const isBar = layout === 'bar';
  return (
    <nav
      aria-label="Principal"
      className={isBar ? 'border-t border-bark bg-paper' : 'self-stretch'}
    >
      <ul className={isBar ? 'flex' : 'flex h-full gap-1'}>
        {items.map((item) => (
          <li key={item.href} className={isBar ? 'flex-1' : ''}>
            <Link
              href={item.href}
              {...(item.active ? { 'aria-current': 'page' as const } : {})}
              className={
                'flex min-h-14 items-center gap-2 text-sm font-bold ' +
                'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ' +
                (isBar ? 'flex-col justify-center border-t-2 ' : 'h-full border-b-2 px-4 ') +
                (item.active ? 'border-accent text-accent' : 'border-transparent text-ink-soft')
              }
            >
              {item.icon}
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
