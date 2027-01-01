import { Link } from 'react-router';

/** Volver a la pantalla anterior conocida; conserva la etiqueta de la cuenta. */
export function BackLink({ to, label, state }: { to: string; label: string; state?: unknown }) {
  return (
    <Link
      to={to}
      state={state}
      className="-ml-1 inline-flex min-h-11 items-center gap-1 self-start pr-2 text-sm font-bold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-accent"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none">
        <path d="M10 3 5 8l5 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
      {label}
    </Link>
  );
}
