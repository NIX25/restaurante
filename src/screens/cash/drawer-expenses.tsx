import type { CashClosureView, ExpenseCategoryView, ExpenseView } from '@/contract';
import { Button, Field, PriceLine, SelectField, formatMoney } from '@/ui';
import { useState } from 'react';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import { parseMoneyInput } from './money-input';

const localDate = (instant: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);

/**
 * Gastos pagados con dinero de la caja en esta jornada (pedido de Kevin): se anotan antes de
 * contar, y bajan el "Debe haber" para que el cierre cuadre. El servidor les pone la fecha de hoy.
 */
export function DrawerExpenses({
  closure,
  onChange,
}: {
  closure: CashClosureView;
  onChange: () => void;
}) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const money = (amount: string) => formatMoney(amount, business.currency);
  const from = localDate(new Date(closure.openedAt), business.timezone);
  const to = localDate(new Date(), business.timezone);
  const categories = useResource('expense-categories', (signal) =>
    api.get<ExpenseCategoryView[]>('/api/core/expense-categories', { signal }),
  );
  const list = useResource(`drawer-expenses:${closure.id}`, (signal) =>
    api.get<ExpenseView[]>(`/api/core/expenses?from=${from}&to=${to}&cashClosureId=${closure.id}`, {
      signal,
    }),
  );
  const [description, setDescription] = useState('');
  const [raw, setRaw] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [tried, setTried] = useState(false);
  const amount = parseMoneyInput(raw);
  const active = (categories.data ?? []).filter((c) => c.active);
  const category = categoryId || active[0]?.id || '';
  const errors = {
    description: description.trim() ? undefined : 'Escribe qué se pagó.',
    amount: amount ? undefined : 'Escribe un monto como 25 o 25.50.',
  };
  const add = useAction(async () => {
    await api.post('/api/core/expenses', {
      date: to,
      categoryId: category,
      description: description.trim(),
      amount,
      paidFromDrawer: true,
    });
    setDescription('');
    setRaw('');
    setTried(false);
    list.reload();
    onChange();
  });
  const rows = (list.data ?? []).filter((e) => e.active);

  return (
    <section
      aria-labelledby="expenses-title"
      className="flex flex-col gap-3 border-t border-sand pt-4"
    >
      <h2 id="expenses-title" className="font-display text-2xl italic">
        Gastos de hoy
      </h2>
      <p className="text-sm text-ink-soft">
        Lo que se pagó con dinero de la caja (hielo, gas, un proveedor). Se resta de lo que debe
        haber.
      </p>
      {rows.length > 0 && (
        <ul className="flex flex-col">
          {rows.map((e) => (
            <li key={e.id} className="py-1">
              <PriceLine
                name={e.description}
                price={money(e.amount)}
                detail={active.find((c) => c.id === e.categoryId)?.name ?? ''}
              />
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (!errors.description && !errors.amount && category) void add.run();
        }}
      >
        <Field
          label="Qué se pagó"
          value={description}
          maxLength={200}
          onChange={(e) => setDescription(e.target.value)}
          error={tried ? errors.description : undefined}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Monto"
            inputMode="decimal"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            error={tried ? errors.amount : undefined}
          />
          <SelectField
            label="Categoría"
            options={active.map((c) => ({ value: c.id, label: c.name }))}
            value={category}
            onChange={(e) => setCategoryId(e.target.value)}
          />
        </div>
        {(add.error ?? (list.error ? errorMessage(list.error) : null)) && (
          <p role="alert" className="font-bold text-danger">
            {add.error ?? errorMessage(list.error)}
          </p>
        )}
        <Button type="submit" variant="secondary" disabled={add.pending || !category}>
          {add.pending ? 'Anotando…' : 'Anotar gasto'}
        </Button>
      </form>
    </section>
  );
}
