import { Button, Field, MenuHeading, ThumbBar, ThumbButton, formatMoney } from '@/ui';
import { useState } from 'react';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { BackLink } from '../../layout/BackLink';
import { formatCents, toCents } from '@/domain/money';
import { blockAmountCents } from '@/domain/timeline';
import { parseMoneyInput } from '../cash/money-input';
import { parseBlocks } from './blocks';

interface TableRow {
  id: string;
  number: number;
  label: string;
  zone: string;
  sort: number;
  active: boolean;
}

interface ResourceRow {
  id: string;
  name: string;
  tableId: string | null;
  hourlyRate: string;
  blockMinutes: number[];
  graceMinutes: number;
  active: boolean;
}

function TableEditor({ table, onDone }: { table: TableRow | null; onDone: () => void }) {
  const { api } = useAuth();
  const [label, setLabel] = useState(table?.label ?? '');
  const [zone, setZone] = useState(table?.zone ?? '');
  const [number, setNumber] = useState(table ? String(table.number) : '');
  const n = Number(number);
  const valid = label.trim() && zone.trim() && Number.isInteger(n) && n > 0;
  const save = useAction(async () => {
    const body = { label: label.trim(), zone: zone.trim(), number: n };
    if (table) await api.patch(`/api/orders/tables/${table.id}`, body);
    else await api.post('/api/orders/tables', body);
    onDone();
  });
  const toggle = useAction(async () => {
    if (!table) return;
    await api.patch(`/api/orders/tables/${table.id}`, { active: !table.active });
    onDone();
  });
  const busy = save.pending || toggle.pending;
  return (
    <div className="flex flex-col gap-3 border-l-2 border-accent bg-sand/60 p-3">
      <div className="grid grid-cols-[5rem_1fr] gap-3">
        <Field
          label="Número"
          inputMode="numeric"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <Field
          label="Nombre"
          value={label}
          maxLength={40}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <Field
        label="Zona"
        value={zone}
        maxLength={40}
        hint="Adentro, Afuera, Billar… Las mesas se agrupan por zona."
        onChange={(e) => setZone(e.target.value)}
      />
      <div className={`grid gap-2 ${table ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {table && (
          <Button variant="quiet" disabled={busy} onClick={() => void toggle.run()}>
            {table.active ? 'Quitar' : 'Volver a poner'}
          </Button>
        )}
        <Button variant="secondary" disabled={busy} onClick={onDone}>
          Cerrar
        </Button>
        <Button disabled={busy || !valid} onClick={() => void save.run()}>
          {save.pending ? 'Guardando…' : table ? 'Guardar' : 'Crear mesa'}
        </Button>
      </div>
      {(save.error ?? toggle.error) && (
        <p role="alert" className="font-bold text-danger">
          {save.error ?? toggle.error}
        </p>
      )}
    </div>
  );
}

function ResourceEditor({ resource, onDone }: { resource: ResourceRow; onDone: () => void }) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const [rate, setRate] = useState(resource.hourlyRate);
  const [blocks, setBlocks] = useState(resource.blockMinutes.join(', '));
  const [grace, setGrace] = useState(String(resource.graceMinutes));
  const parsedRate = parseMoneyInput(rate);
  const parsedBlocks = parseBlocks(blocks);
  const g = Number(grace);
  const valid = parsedRate && parsedBlocks && Number.isInteger(g) && g >= 0 && g <= 120;
  const save = useAction(async () => {
    await api.patch(`/api/timer/resources/${resource.id}`, {
      hourlyRate: parsedRate,
      blockMinutes: parsedBlocks,
      graceMinutes: g,
    });
    onDone();
  });
  return (
    <div className="flex flex-col gap-3 border-l-2 border-accent bg-sand/60 p-3">
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Tarifa por hora"
          inputMode="decimal"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
          error={parsedRate ? undefined : 'Escribe un monto como 35 o 35.50.'}
        />
        <Field
          label="Tolerancia (min)"
          inputMode="numeric"
          value={grace}
          onChange={(e) => setGrace(e.target.value)}
        />
      </div>
      <Field
        label="Bloques (minutos)"
        value={blocks}
        onChange={(e) => setBlocks(e.target.value)}
        error={parsedBlocks ? undefined : 'Escribe minutos separados por coma: 30, 60.'}
        hint={
          parsedRate && parsedBlocks
            ? parsedBlocks
                .map(
                  (m) =>
                    `${m} min = ${formatMoney(formatCents(blockAmountCents(toCents(parsedRate), m)), business.currency)}`,
                )
                .join('; ')
            : 'Cada bloque cuesta en proporción a la tarifa.'
        }
      />
      <p className="text-sm text-ink-soft">Los bloques ya pedidos conservan su precio.</p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={save.pending} onClick={onDone}>
          Cerrar
        </Button>
        <Button disabled={save.pending || !valid} onClick={() => void save.run()}>
          {save.pending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
      {save.error && (
        <p role="alert" className="font-bold text-danger">
          {save.error}
        </p>
      )}
    </div>
  );
}

/** Mesas del local y tarifas del billar (plan 09). */
export function TablesAdmin() {
  const { api } = useAuth();
  const { business } = useBusiness();
  const session = useSession();
  const timer = session.modules.includes('timer');
  const [editing, setEditing] = useState<string | null>(null);
  const tables = useResource('admin:tables', (signal) =>
    api.get<TableRow[]>('/api/orders/tables/all', { signal }),
  );
  const resources = useResource(timer ? 'admin:resources' : null, (signal) =>
    api.get<ResourceRow[]>('/api/timer/resources', { signal }),
  );
  const done = () => {
    setEditing(null);
    tables.reload();
    resources.reload();
  };
  const zones = [...new Set((tables.data ?? []).map((t) => t.zone))];

  return (
    <section
      aria-labelledby="tables-admin-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading
        id="tables-admin-title"
        title="Mesas"
        note={tables.data ? `${tables.data.filter((t) => t.active).length} en uso` : 'Cargando…'}
      />
      {editing === 'new' && <TableEditor table={null} onDone={done} />}
      {zones.map((zone) => (
        <section key={zone} aria-labelledby={`zone-${zone}`} className="flex flex-col">
          <h2
            id={`zone-${zone}`}
            className="border-b border-sand pb-1 font-display text-2xl italic"
          >
            {zone}
          </h2>
          <ul className="flex flex-col">
            {(tables.data ?? [])
              .filter((t) => t.zone === zone)
              .map((t) => (
                <li key={t.id} className="flex flex-col gap-2 border-b border-sand py-2">
                  <button
                    type="button"
                    aria-expanded={editing === t.id}
                    onClick={() => setEditing(editing === t.id ? null : t.id)}
                    className={`flex items-baseline justify-between text-left focus-visible:outline-2 focus-visible:outline-accent ${t.active ? '' : 'text-ink-soft line-through'}`}
                  >
                    <span className="font-display text-xl">{t.label}</span>
                    <span className="text-sm text-ink-soft">número {t.number}</span>
                  </button>
                  {editing === t.id && <TableEditor table={t} onDone={done} />}
                </li>
              ))}
          </ul>
        </section>
      ))}

      {timer && (resources.data ?? []).length > 0 && (
        <section
          aria-labelledby="billiard-title"
          className="flex flex-col gap-1 border-t-2 border-ink pt-3"
        >
          <h2 id="billiard-title" className="font-display text-2xl italic">
            Tarifas del billar
          </h2>
          <ul className="flex flex-col">
            {(resources.data ?? []).map((r) => (
              <li key={r.id} className="flex flex-col gap-2 border-b border-sand py-2">
                <button
                  type="button"
                  aria-expanded={editing === r.id}
                  onClick={() => setEditing(editing === r.id ? null : r.id)}
                  className="flex items-baseline justify-between text-left focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span className="font-display text-xl">{r.name}</span>
                  <span className="text-sm text-ink-soft">
                    {formatMoney(r.hourlyRate, business.currency)} la hora, bloques de{' '}
                    {r.blockMinutes.join(' y ')} min
                  </span>
                </button>
                {editing === r.id && <ResourceEditor resource={r} onDone={done} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing === null && (
        <ThumbBar>
          <ThumbButton strong onClick={() => setEditing('new')}>
            Mesa nueva
          </ThumbButton>
        </ThumbBar>
      )}
    </section>
  );
}
