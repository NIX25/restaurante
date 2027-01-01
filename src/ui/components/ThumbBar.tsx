import type { ButtonHTMLAttributes, ReactNode } from 'react';

/**
 * Acciones al pulgar (decisions/0021, pieza de la dirección C): fija abajo mientras se hace scroll.
 * En celular queda sobre la barra de navegación; desde 768 px al pie del contenido.
 */
export function ThumbBar({ children, notice }: { children: ReactNode; notice?: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(3.5rem+3px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-auto flex flex-col gap-2 border-t border-bark bg-paper p-3 md:static md:mx-0 md:mt-2 md:px-0">
      {/* Avisos de la acción (un error al ocupar): aquí se ven, nunca quedan tapados por la barra. */}
      {notice && (
        <p role="alert" className="font-bold text-danger">
          {notice}
        </p>
      )}
      <div className="grid auto-cols-fr grid-flow-col gap-2">{children}</div>
    </div>
  );
}

export interface ThumbButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  strong?: boolean;
}

/** Botón de 56 px de alto; `strong` es la acción principal. */
export function ThumbButton({ strong = false, className = '', type, ...props }: ThumbButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={
        'min-h-14 rounded-md px-3 text-base font-bold transition-colors ' +
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ' +
        'disabled:cursor-not-allowed disabled:opacity-50 ' +
        (strong
          ? 'bg-accent text-paper hover:bg-ink '
          : 'border border-bark text-ink hover:bg-sand ') +
        className
      }
      {...props}
    />
  );
}
