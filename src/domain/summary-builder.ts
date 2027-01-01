import type { SummaryView } from '@/contract';
import { allocateProportionally } from './allocation';
import { formatCents, toCents } from './money';

const PAYMENT_METHODS = ['cash', 'card', 'transfer'] as const;

/** Lo que importa de un pago para el resumen (la base manda solo esto). */
export interface PaymentRow {
  tabId: string;
  amount: string;
  surcharge: string;
  method: string;
  status: string;
}

/** Lo que devuelve `report_monthly`: el dinero en texto decimal, tal como sale de la base. */
export interface MonthlyData {
  range: { from: string; to: string };
  payments: PaymentRow[];
  lines: {
    tabId: string;
    category: string;
    areaId: string | null;
    areaName: string;
    amount: string;
  }[];
  expenses: { categoryId: string; name: string; amount: string }[];
}

/** One slice of what a tab sold: an item group or a module charge, in cents. */
export interface SaleLine {
  tabId: string;
  category: string;
  areaId: string | null;
  areaName: string;
  cents: number;
}

export interface ExpenseTotal {
  categoryId: string;
  name: string;
  cents: number;
}

export interface SummaryInput {
  range: { from: Date; to: Date | null };
  payments: readonly PaymentRow[];
  lines: readonly SaleLine[];
  expenses: readonly ExpenseTotal[];
}

const sum = (values: Iterable<number>): number => {
  let total = 0;
  for (const value of values) total += value;
  return total;
};

/**
 * Sales are what the payments of the range paid for: each payment's `amount` is spread over the
 * lines of its tab in proportion, so a tab paid across two shifts is split between them and the
 * parts always add up to the payments (no tab is counted by the shift it was opened in).
 */
export function buildSummary(input: SummaryInput): SummaryView {
  // Un pago rechazado nunca entró a la caja (decisions/0022): no cuenta en ningún total.
  const payments = input.payments.filter((payment) => payment.status !== 'rejected');
  const paidByTab = new Map<string, number>();
  for (const payment of payments) {
    paidByTab.set(payment.tabId, (paidByTab.get(payment.tabId) ?? 0) + toCents(payment.amount));
  }
  const { byCategory, byArea } = spreadSales(paidByTab, input.lines);
  const salesTotal = sum(paidByTab.values());
  const expensesTotal = sum(input.expenses.map((expense) => expense.cents));
  const pending = payments.filter((payment) => payment.status === 'pending');
  const amountOf = (rows: readonly PaymentRow[]) =>
    sum(rows.map((payment) => toCents(payment.amount)));
  return {
    range: { from: input.range.from.toISOString(), to: input.range.to?.toISOString() ?? null },
    sales: {
      total: formatCents(salesTotal),
      byCategory: [...byCategory]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, cents]) => ({ category, amount: formatCents(cents) })),
      byArea: [...byArea.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((area) => ({ areaId: area.areaId, name: area.name, amount: formatCents(area.cents) })),
    },
    surcharges: formatCents(sum(payments.map((p) => toCents(p.surcharge)))),
    paymentsByMethod: PAYMENT_METHODS.map((method) => {
      const ofMethod = payments.filter((payment) => payment.method === method);
      return {
        method,
        confirmed: formatCents(amountOf(ofMethod.filter((p) => p.status === 'confirmed'))),
        pending: formatCents(amountOf(ofMethod.filter((p) => p.status === 'pending'))),
      };
    }),
    pending: { count: pending.length, amount: formatCents(amountOf(pending)) },
    expenses: {
      total: formatCents(expensesTotal),
      byCategory: input.expenses.map((expense) => ({
        categoryId: expense.categoryId,
        name: expense.name,
        amount: formatCents(expense.cents),
      })),
    },
    net: formatCents(salesTotal - expensesTotal),
  };
}

function spreadSales(paidByTab: ReadonlyMap<string, number>, lines: readonly SaleLine[]) {
  const linesByTab = new Map<string, SaleLine[]>();
  for (const line of lines)
    linesByTab.set(line.tabId, [...(linesByTab.get(line.tabId) ?? []), line]);
  const byCategory = new Map<string, number>();
  const byArea = new Map<string, { areaId: string | null; name: string; cents: number }>();
  for (const [tabId, paid] of paidByTab) {
    const tabLines = linesByTab.get(tabId) ?? [];
    const parts = allocateProportionally(
      paid,
      tabLines.map((line) => line.cents),
    );
    tabLines.forEach((line, index) => {
      const cents = parts[index] ?? 0;
      byCategory.set(line.category, (byCategory.get(line.category) ?? 0) + cents);
      const key = line.areaId ?? `none:${line.areaName}`;
      const area = byArea.get(key) ?? { areaId: line.areaId, name: line.areaName, cents: 0 };
      byArea.set(key, { ...area, cents: area.cents + cents });
    });
  }
  return { byCategory, byArea };
}

/** Del formato de la base al de buildSummary. */
export function summaryFromMonthly(data: MonthlyData): SummaryView {
  return buildSummary({
    range: { from: new Date(data.range.from), to: new Date(data.range.to) },
    payments: data.payments,
    lines: data.lines.map(({ amount, ...line }) => ({ ...line, cents: toCents(amount) })),
    expenses: data.expenses.map(({ amount, ...expense }) => ({
      ...expense,
      cents: toCents(amount),
    })),
  });
}
