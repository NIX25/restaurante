import type { BusinessView, SessionView } from '@/contract';
import { createContext, useContext } from 'react';

export interface BusinessContextValue {
  business: BusinessView;
  /** Logo validado del tema, o null: se muestra el nombre en Fraunces. */
  logo: string | null;
}

export const BusinessContext = createContext<BusinessContextValue | null>(null);
export const SessionContext = createContext<SessionView | null>(null);

export function useBusiness(): BusinessContextValue {
  const value = useContext(BusinessContext);
  if (!value) throw new Error('useBusiness must be used inside BusinessGate');
  return value;
}

export function useSession(): SessionView {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionGate');
  return value;
}
