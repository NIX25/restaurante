import { useLocation } from 'react-router';

/** Etiqueta que trae la lista ("Cuenta #3"); si se entra directo por URL, "Cuenta". */
export function useTabLabel(): string {
  const state: unknown = useLocation().state;
  return state && typeof state === 'object' && 'label' in state && typeof state.label === 'string'
    ? state.label
    : 'Cuenta';
}
