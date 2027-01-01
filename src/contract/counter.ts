// Contrato del módulo `counter` (Pedidos de una tienda): solo tipos.
import type { ItemView, PaymentView } from './dto';

/** Apartado (falta entregar), por cobrar (entregado con saldo), listo o cancelado. */
export type OrderState = 'reserved' | 'unpaid' | 'done' | 'cancelled';

export interface OrderView {
  id: string;
  customer: { name: string | null; phone: string | null; address: string | null };
  /** `YYYY-MM-DD` o null. */
  deliverOn: string | null;
  note: string | null;
  state: OrderState;
  delivered: boolean;
  total: string;
  paid: string;
  balance: string;
  discount: string;
  /** "2 × Labial 05, 1 × Gloss". */
  summary: string;
  createdAt: string;
  closedAt: string | null;
  cancelReason: string | null;
}

export interface OrderDetailView extends OrderView {
  items: ItemView[];
  payments: PaymentView[];
}

export type PaymentMethod = 'cash' | 'transfer' | 'card';

export interface NewOrderBody {
  customer?: { name?: string; phone?: string; address?: string };
  deliverOn?: string;
  note?: string;
  items: { productId: string; quantity: number; discount?: string }[];
  discount?: string;
  delivered: boolean;
  payment?: { amount: string; method: PaymentMethod };
}
