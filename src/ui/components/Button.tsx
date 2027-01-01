import type { ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

const base =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 font-bold ' +
  'transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-paper hover:bg-ink',
  secondary: 'border border-bark text-ink hover:bg-sand',
  quiet: 'px-2 text-accent underline-offset-4 hover:underline',
};

/** Boton con objetivo tactil de 44 px. `type` es "button" salvo que se pida otro. */
export function Button({ variant = 'primary', className = '', type, ...props }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={`${base} ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
