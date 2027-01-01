// Contrato del módulo `prep` (cocina y barra): solo tipos.

export interface PrepAreaView {
  id: string;
  name: string;
}

export interface PrepItemView {
  id: string;
  tabId: string;
  /** "Mesa 5", "Para llevar"; null = cuenta sin nombre. */
  tabLabel: string | null;
  tabOpenedAt: string;
  productName: string;
  quantity: number;
  note: string | null;
  /** Combo del que sale (los hijos de combo van a su área). */
  comboName: string | null;
  createdAt: string;
  deliveredAt: string | null;
}

export interface PrepQueueView {
  now: string;
  pending: PrepItemView[];
  /** Entregados hace poco, para poder deshacer un toque por error. */
  recent: PrepItemView[];
  undoMinutes: number;
}
