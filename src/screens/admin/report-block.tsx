import type { ReactNode } from 'react';

/** Una sección de los reportes, con su título. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 border-t border-sand pt-3">
      <h2 className="font-display text-xl italic">{title}</h2>
      {children}
    </section>
  );
}
