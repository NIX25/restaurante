// Contrato del módulo `timer` (plan 07): solo tipos.

export interface TimerBlockView {
  id: string;
  minutes: number;
  amount: string;
  fromCombo: boolean;
  /** null = crédito de combo aún sin usar. */
  startedAt: string | null;
}

export interface TimerSessionView {
  id: string;
  tabId: string;
  startedAt: string;
  /** Fin del tiempo pedido; el contador y el aviso de vencido salen de aquí. */
  endsAt: string | null;
  blocks: TimerBlockView[];
}

export interface TimerResourceView {
  id: string;
  name: string;
  tableId: string | null;
  hourlyRate: string;
  blockMinutes: number[];
  graceMinutes: number;
  session: TimerSessionView | null;
}

export interface TimerCreditView extends TimerBlockView {
  tabId: string;
}

export interface TimerBoardView {
  /** Hora del servidor, para que el contador del celular no dependa de su reloj. */
  now: string;
  resources: TimerResourceView[];
  /** Tiempo de combos aún sin usar, por cuenta abierta. */
  credits: TimerCreditView[];
}

export interface EndedSessionView {
  id: string;
  extraMinutes: number;
  needsReview: boolean;
}

export interface TimerReviewView {
  sessionId: string;
  resourceName: string;
  tabId: string;
  startedAt: string;
  endedAt: string;
  extraMinutes: number;
}
