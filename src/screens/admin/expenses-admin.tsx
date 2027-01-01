import type { ExpenseCategoryView, ExpenseView } from '@/contract';
import {
  Button,
  Field,
  MenuHeading,
  PriceLine,
  SelectField,
  ThumbBar,
  ThumbButton,
  formatMoney,
} from '@/ui';
import { formatCents, toCents } from '@/domain/money';
import { useState } from 'react';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';
import { parseMoneyInput } from '../cash/money-input';
import { currentMonth, localDate, monthName, monthRange, shiftMonth } from './month';
import { useIsShop } from '../../boot/business-kind';

function NewExpense({
  categories,
  today,
  onDone,
}: {
  categories: readonly ExpenseCategoryView[];
  today: string;
  onDone: () => void;
}) {
  const { api } = useAuth();
  const tracksStock = useSession().modules.includes('stock');
  const active = categories.filter((c) => c.active);
  const [description, setDescription] = useState('');
  const [raw, setRaw] = useState('');
  const [date, setDate] = useState(today);
  const [categoryId, setCategoryId] = useState(active[0]?.id ?? '');
  const [supplier, setSupplier] = useState('');
  const [fromDrawer, setFromDrawer] = useState(false);
  const shop = useIsShop();
  const amount = parseMoneyInput(raw);
  const valid = description.trim() && amount && categoryId && date <= today;
  const save = useAction(async () => {
    await api.post('/api/core/expenses', {
      date,
      categoryId,
      description: description.trim(),
      amount,
      paidFromDrawer: fromDrawer,
      ...(supplier.trim() ? { supplier: supplier.trim() } : {}),
    });
    onDone();
  });
  return (
    <div className="flex flex-col gap-3 rounded-md border border-bark p-4">
      <h2 className="font-display text-2xl italic">Gasto nuevo</h2>
      {tracksStock && (
        <p className="text-sm text-ink-soft">
          {shop
            ? 'La mercadería se anota en Registrar caja: ahí el gasto se anota solo. Si la anotas aquí también, se cuenta dos veces.'
            : 'Las bebidas que llevan existencias se compran desde Existencias: ahí el gasto se anota solo. Si la anotas aquí también, se cuenta dos veces.'}
        </p>
      )}
      <Field
        label="Qué se pagó"
        value={description}
        maxLength={200}
        onChange={(e) => setDescription(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Monto"
          inputMode="decimal"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
        />
        <Field
          label="Fecha"
          type="date"
          max={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Categoría"
          options={active.map((c) => ({ value: c.id, label: c.name }))}
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        />
        <Field
          label="Proveedor (opcional)"
          value={supplier}
          maxLength={80}
          onChange={(e) => setSupplier(e.target.value)}
        />
      </div>
      {!shop && (
        <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
          <input
            type="checkbox"
            checked={fromDrawer}
            onChange={(e) => setFromDrawer(e.target.checked)}
            className="size-5 accent-accent"
          />
          Se pagó con dinero de la caja de hoy
        </label>
      )}
      {save.error && (
        <p role="alert" className="font-bold text-danger">
          {save.error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onDone} disabled={save.pending}>
          Cancelar
        </Button>
        <Button disabled={!valid || save.pending} onClick={() => void save.run()}>
          {save.pending ? 'Guardando…' : 'Guardar gasto'}
        </Button>
      </div>
    </div>
  );
}

function Categories({
  categories,
  onChange,
}: {
  categories: readonly ExpenseCategoryView[];
  onChange: () => void;
}) {
  const { api } = useAuth();
  const [name, setName] = useState('');
  // Las quitadas no ocupan espacio: se ven solo si se piden (nada se borra).
  const [showRemoved, setShowRemoved] = useState(false);
  const removed = categories.filter((c) => !c.active);
  const listed = showRemoved ? categories : categories.filter((c) => c.active);
  const add = useAction(async () => {
    await api.post('/api/core/expense-categories', { name: name.trim() });
    setName('');
    onChange();
  });
  const toggle = useAction(async (c: ExpenseCategoryView) => {
    await api.patch(`/api/core/expense-categories/${c.id}`, { active: !c.active });
    onChange();
  });
  return (
    <section aria-labelledby="cats-title" className="flex flex-col gap-2 border-t border-sand pt-3">
      <h2 id="cats-title" className="font-display text-xl italic">
        Categorías
      </h2>
      <ul className="flex flex-col divide-y divide-sand">
        {listed.map((c) => (
          <li key={c.id} className="flex items-center justify-between py-1">
            <span className={c.active ? '' : 'text-ink-soft line-through'}>{c.name}</span>
            <Button variant="quiet" disabled={toggle.pending} onClick={() => void toggle.run(c)}>
              {c.active ? 'Quitar' : 'Volver a usar'}
            </Button>
          </li>
        ))}
      </ul>
      {removed.length > 0 && (
        <Button variant="quiet" className="w-fit" onClick={() => setShowRemoved((v) => !v)}>
          {showRemoved ? 'Ocultar las quitadas' : `Ver quitadas (${removed.length})`}
        </Button>
      )}
      <div className="flex items-end gap-2">
        <Field
          className="flex-1"
          label="Categoría nueva"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          variant="secondary"
          disabled={!name.trim() || add.pending}
          onClick={() => void add.run()}
        >
          Agregar
        </Button>
      </div>
      {(add.error ?? toggle.error) && (
        <p role="alert" className="font-bold text-danger">
          {add.error ?? toggle.error}
        </p>
      )}
    </section>
  );
}

/** Gastos del dueño (plan 09): todos los del mes, uno nuevo y las categorías. */
export function ExpensesAdmin() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const today = localDate(new Date(), business.timezone);
  const [month, setMonth] = useState(() => currentMonth(new Date(), business.timezone));
  const [creating, setCreating] = useState(false);
  const range = monthRange(month, today);
  const list = useResource(`expenses:${month}`, (signal) =>
    api.get<ExpenseView[]>(`/api/core/expenses?from=${range.from}&to=${range.to}`, { signal }),
  );
  const categories = useResource('expense-categories:all', (signal) =>
    api.get<ExpenseCategoryView[]>('/api/core/expense-categories', { signal }),
  );
  const rows = (list.data ?? [])
    .filter((e) => e.active)
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = formatCents(rows.reduce((sum, e) => sum + toCents(e.amount), 0));
  const nameOf = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? '';

  return (
    <section
      aria-labelledby="expenses-admin-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading
        id="expenses-admin-title"
        title="Gastos"
        note={`${monthName(month)}: ${formatMoney(total, business.currency)}`}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, -1))}>
          Mes anterior
        </Button>
        <Button
          variant="secondary"
          disabled={month === today.slice(0, 7)}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          Mes siguiente
        </Button>
      </div>
      {creating && categories.data && (
        <NewExpense
          categories={categories.data}
          today={today}
          onDone={() => {
            setCreating(false);
            list.reload();
          }}
        />
      )}
      <ul className="flex flex-col">
        {rows.map((e) => (
          <li key={e.id} className="border-b border-sand py-2">
            <PriceLine
              name={e.description}
              price={formatMoney(e.amount, business.currency)}
              detail={`${e.date}, ${nameOf(e.categoryId)}${e.supplier ? `, ${e.supplier}` : ''}${e.paidFromDrawer ? ', de la caja' : ''}`}
            />
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="text-ink-soft">Sin gastos este mes.</p>}
      {categories.data && <Categories categories={categories.data} onChange={categories.reload} />}
      {!creating && (
        <ThumbBar>
          <ThumbButton strong onClick={() => setCreating(true)}>
            Gasto nuevo
          </ThumbButton>
        </ThumbBar>
      )}
    </section>
  );
}
