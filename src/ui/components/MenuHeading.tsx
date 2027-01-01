import type { ReactNode } from 'react';

export interface MenuHeadingProps {
  title: ReactNode;
  /** Dato de apoyo en frase normal bajo el filete ("4 abiertas", "Abierta a las 10:32"). */
  note?: ReactNode;
  id?: string;
}

/** Título de página como en el menú impreso: Fraunces itálica centrada sobre filete doble. */
export function MenuHeading({ title, note, id }: MenuHeadingProps) {
  return (
    <header className="flex flex-col items-center gap-2 pt-2 pb-3 text-center">
      <h1 id={id} className="font-display text-3xl italic leading-none md:text-4xl">
        {title}
      </h1>
      <span aria-hidden className="flex w-32 flex-col gap-[3px]">
        <span className="border-t border-ink" />
        <span className="border-t border-ink" />
      </span>
      {note && <p className="text-sm text-ink-soft">{note}</p>}
    </header>
  );
}
