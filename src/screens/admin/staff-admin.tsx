import type { InvitationView, StaffView } from '@/contract';
import { Button, Field, MenuHeading, SelectField } from '@/ui';
import { useState } from 'react';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { BackLink } from '../../layout/BackLink';
import { useIsShop } from '../../boot/business-kind';

const ROLES = [
  { value: 'waiter', label: 'Mesero' },
  { value: 'cashier', label: 'Caja' },
  { value: 'kitchen', label: 'Cocina' },
  { value: 'bar', label: 'Barra' },
  { value: 'owner', label: 'Dueño' },
] as const;

/** En una tienda: solo dueña y quien le ayuda a vender (rol de caja). */
const SHOP_ROLES = [
  { value: 'cashier', label: 'Ventas' },
  { value: 'owner', label: 'Dueña' },
] as const;

function useRoles() {
  return useIsShop() ? SHOP_ROLES : ROLES;
}

/** El código se muestra una sola vez: la base solo guarda su huella. */
function CodeNotice({ name, invitation }: { name: string; invitation: InvitationView }) {
  const until = new Date(invitation.expiresAt).toLocaleDateString('es-GT', {
    day: 'numeric',
    month: 'long',
  });
  return (
    <div role="status" className="flex flex-col gap-1 border-l-2 border-accent bg-sand/60 p-3">
      <span className="text-sm">
        Código para {name} (vence el {until}):
      </span>
      <span className="font-display text-3xl tracking-widest">{invitation.code}</span>
      <span className="text-sm text-ink-soft">
        Dáselo en persona. En la app crea su cuenta con un usuario (o su correo) y una contraseña, y
        escribe el código una vez. No se vuelve a mostrar.
      </span>
    </div>
  );
}

function NewStaff({
  onCreated,
}: {
  onCreated: (name: string, invitation: InvitationView) => void;
}) {
  const { api } = useAuth();
  const [name, setName] = useState('');
  const roles = useRoles();
  const [role, setRole] = useState<string>(roles[0].value);
  const create = useAction(async () => {
    const result = await api.post<{ staff: StaffView } & InvitationView>('/api/core/staff', {
      name: name.trim(),
      role,
    });
    onCreated(result.staff.name, result);
    setName('');
  });
  return (
    <form
      className="grid grid-cols-[1fr_9rem] items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void create.run();
      }}
    >
      <Field
        label="Nombre"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        error={create.error ?? undefined}
      />
      <SelectField
        label="Puesto"
        options={roles}
        value={role}
        onChange={(e) => setRole(e.target.value)}
      />
      <Button type="submit" className="col-span-2" disabled={!name.trim() || create.pending}>
        Agregar y dar código
      </Button>
    </form>
  );
}

function StaffRow({
  person,
  onChanged,
  onCode,
}: {
  person: StaffView;
  onChanged: () => void;
  onCode: (invitation: InvitationView) => void;
}) {
  const { api } = useAuth();
  const roles = useRoles();
  const update = useAction(async (patch: Partial<Pick<StaffView, 'role' | 'active'>>) => {
    await api.patch(`/api/core/staff/${person.id}`, patch);
    onChanged();
  });
  const renew = useAction(async () =>
    onCode(await api.post<InvitationView>(`/api/core/staff/${person.id}/code`)),
  );
  const busy = update.pending || renew.pending;
  return (
    <li
      className={`flex flex-col gap-2 border-b border-sand py-3 ${person.active ? '' : 'text-ink-soft'}`}
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className={`font-display text-xl ${person.active ? '' : 'line-through'}`}>
          {person.name}
        </span>
        <span className="text-sm text-ink-soft">
          {!person.active ? 'Dado de baja' : person.linked ? 'Con cuenta' : 'Aún no entra'}
        </span>
      </span>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField
          label="Puesto"
          className="w-36"
          options={roles}
          value={person.role}
          disabled={busy || !person.active}
          onChange={(e) => void update.run({ role: e.target.value })}
        />
        {person.active && (
          <Button variant="secondary" disabled={busy} onClick={() => void renew.run()}>
            Código nuevo
          </Button>
        )}
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void update.run({ active: !person.active })}
        >
          {person.active ? 'Dar de baja' : 'Reactivar'}
        </Button>
      </div>
      {(update.error || renew.error) && (
        <p className="text-sm font-bold text-danger">{update.error ?? renew.error}</p>
      )}
    </li>
  );
}

/** Personal: el dueño crea el puesto, le da el código y la persona entra con su propia cuenta. */
export function StaffAdmin() {
  const { api } = useAuth();
  const { data, reload } = useResource('admin:staff', (signal) =>
    api.get<StaffView[]>('/api/core/staff', { signal }),
  );
  const [notice, setNotice] = useState<{ name: string; invitation: InvitationView } | null>(null);
  const people = [...(data ?? [])].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name),
  );
  return (
    <section
      aria-labelledby="staff-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4"
    >
      <BackLink to="/negocio" label="Negocio" />
      <MenuHeading
        id="staff-title"
        title="Personal"
        note={data ? `${data.filter((p) => p.active).length} activos` : 'Cargando…'}
      />
      <NewStaff
        onCreated={(name, invitation) => {
          setNotice({ name, invitation });
          reload();
        }}
      />
      {notice && <CodeNotice name={notice.name} invitation={notice.invitation} />}
      <ul className="flex flex-col">
        {people.map((p) => (
          <StaffRow
            key={p.id}
            person={p}
            onChanged={reload}
            onCode={(invitation) => setNotice({ name: p.name, invitation })}
          />
        ))}
      </ul>
    </section>
  );
}
