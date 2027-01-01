import type { CategoryView } from '@/contract';
import { Button, Field, SelectField } from '@/ui';
import { useState } from 'react';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';

const NEW = '__nueva__';

/**
 * Categoría del producto: las del negocio en su orden y, al final, "+ Nueva categoría…", que se
 * crea aquí mismo sin salir del formulario y queda elegida.
 */
export function CategorySelect({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (categoryId: string) => void;
  error?: string | undefined;
}) {
  const { api } = useAuth();
  const { data, reload } = useResource('admin:categories', (signal) =>
    api.get<CategoryView[]>('/api/core/categories', { signal }),
  );
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const create = useAction(async () => {
    const created = await api.post<CategoryView>('/api/core/categories', { name: name.trim() });
    reload();
    onChange(created.id);
    setAdding(false);
    setName('');
  });
  const options = [
    { value: '', label: data ? 'Elige una categoría' : 'Cargando…' },
    ...(data ?? [])
      .filter((c) => c.active || c.id === value)
      .map((c) => ({ value: c.id, label: c.name })),
    { value: NEW, label: '+ Nueva categoría…' },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SelectField
        label="Categoría"
        options={options}
        value={adding ? NEW : value}
        error={adding ? undefined : error}
        onChange={(e) => {
          if (e.target.value === NEW) {
            setAdding(true);
            return;
          }
          setAdding(false);
          onChange(e.target.value);
        }}
      />
      {adding && (
        <div className="flex flex-col gap-2 border-l-2 border-accent bg-sand/60 p-3">
          <Field
            label="Nombre de la categoría"
            value={name}
            maxLength={40}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (name.trim()) void create.run();
              }
            }}
            error={create.error ?? undefined}
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={create.pending} onClick={() => setAdding(false)}>
              Cancelar
            </Button>
            <Button disabled={!name.trim() || create.pending} onClick={() => void create.run()}>
              {create.pending ? 'Creando…' : 'Crear'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
