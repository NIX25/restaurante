import type { ItemView, ProductView } from '@/contract';
import { Button, Field, MenuHeading, PriceLine, ThumbBar, ThumbButton, formatMoney } from '@/ui';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { BackLink } from '../../layout/BackLink';
import { errorMessage } from '../../api/error-messages';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import {
  MAX_NOTE_LENGTH,
  addOne,
  cartSize,
  itemPayload,
  mixOfLine,
  noteOf,
  quantityOf,
  removeOne,
  setMix,
  setNote,
  withoutSent,
  type Cart,
} from './cart';
import { defaultMix, hasChoices, mixSummary } from './combo-mix';
import { MixEditor } from './mix-editor';
import { productGroups, type GroupId } from './product-groups';
import { useTabLabel } from './tab-label';

/** Hoja "agregar" (decisions/0021): A en la lista, contador de C. Se envía todo junto al final. */
export function AddItems() {
  const { id = '' } = useParams();
  const label = useTabLabel();
  const navigate = useNavigate();
  const { api } = useAuth();
  const { business } = useBusiness();
  const [cart, setCart] = useState<Cart>([]);
  const [group, setGroup] = useState<GroupId>('combos');
  const [query, setQuery] = useState('');
  const [sentCount, setSentCount] = useState(0);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [mixFor, setMixFor] = useState<string | null>(null);
  const {
    data: products,
    error,
    reload,
  } = useResource('products', (signal) => api.get<ProductView[]>('/api/core/products', { signal }));
  const groups = useMemo(() => productGroups(products ?? [], query), [products, query]);
  // Sin combos (una tienda) el grupo elegido por defecto no existe: se toma el primero.
  const activeGroup = groups.some((g) => g.id === group) ? group : (groups[0]?.id ?? '');
  const names = useMemo(() => new Map((products ?? []).map((p) => [p.id, p.name])), [products]);
  const visible = query.trim()
    ? groups.flatMap((g) => g.products)
    : (groups.find((g) => g.id === activeGroup)?.products ?? []);
  const tabPath = `/tabs/${encodeURIComponent(id)}`;

  // Un POST por producto, en orden. Si uno falla, el carrito se queda solo con lo que falta.
  const send = useAction(async () => {
    const sent: string[] = [];
    try {
      for (const line of cart) {
        await api.post<ItemView>(
          `/api/core/tabs/${encodeURIComponent(id)}/items`,
          itemPayload(line),
        );
        sent.push(line.productId);
      }
    } finally {
      setSentCount((n) => n + sent.length);
      setCart((current) => withoutSent(current, sent));
    }
    navigate(tabPath, { state: { label }, replace: true });
  });

  const size = cartSize(cart);

  return (
    <section
      aria-labelledby="add-title"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-3"
    >
      <BackLink to={tabPath} label={label} state={{ label }} />
      <MenuHeading
        id="add-title"
        title={`Agregar a ${label}`}
        note="Toca un producto para sumarlo; con Nota avisas a barra o cocina."
      />
      <Field
        label="Buscar"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {!query.trim() && (
        <nav aria-label="Categorías" className="border-y border-sand">
          <ul className="flex gap-5">
            {groups.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  aria-pressed={g.id === activeGroup}
                  onClick={() => setGroup(g.id)}
                  className={
                    'min-h-11 border-b-2 font-display text-lg italic focus-visible:outline-2 focus-visible:outline-accent ' +
                    (g.id === activeGroup
                      ? 'border-accent text-accent'
                      : 'border-transparent text-ink-soft')
                  }
                >
                  {g.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3 bg-danger-wash p-4">
          <p className="font-bold text-danger">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Reintentar
          </Button>
        </div>
      ) : !products ? (
        <p aria-busy="true" className="text-ink-soft">
          Cargando productos…
        </p>
      ) : visible.length === 0 ? (
        <p className="py-6 text-center font-display text-xl italic text-ink-soft">
          Nada con ese nombre.
        </p>
      ) : (
        <ul className="flex flex-col">
          {visible.map((p) => {
            const count = quantityOf(cart, p.id);
            const note = noteOf(cart, p.id);
            const editing = count > 0 && noteFor === p.id;
            const mix = mixOfLine(cart, p.id);
            const mixing = count > 0 && mix !== undefined && mixFor === p.id;
            return (
              <li key={p.id} className="flex flex-col gap-2 border-b border-sand py-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      setCart((c) => addOne(c, p.id, hasChoices(p) ? defaultMix(p) : undefined))
                    }
                    aria-label={`Agregar ${p.name}`}
                    className={`min-h-11 flex-1 text-left ${count > 0 ? 'basis-full sm:basis-0' : ''} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}
                  >
                    <PriceLine name={p.name} price={formatMoney(p.price, business.currency)} />
                    {count > 0 && mix && (
                      <span className="block text-sm text-ink-soft">
                        {mixSummary(mix, names)}
                        {count > 1 ? ' en cada uno' : ''}
                      </span>
                    )}
                    {count > 0 && note.trim() && !editing && (
                      <span className="block text-sm font-bold text-accent">{note}</span>
                    )}
                  </button>
                  {count > 0 && (
                    <div className="ml-auto flex items-center gap-3">
                      {mix && (
                        <button
                          type="button"
                          aria-pressed={mixing}
                          aria-label={`Mezcla de ${p.name}`}
                          onClick={() => setMixFor(mixing ? null : p.id)}
                          className={
                            'min-h-11 rounded-sm border px-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-accent ' +
                            (mixing ? 'border-accent text-accent' : 'border-bark text-ink-soft')
                          }
                        >
                          Mezcla
                        </button>
                      )}
                      <button
                        type="button"
                        aria-pressed={editing}
                        aria-label={`Nota para ${p.name}`}
                        onClick={() => setNoteFor(editing ? null : p.id)}
                        className={
                          'min-h-11 rounded-sm border px-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-accent ' +
                          (editing || note.trim()
                            ? 'border-accent text-accent'
                            : 'border-bark text-ink-soft')
                        }
                      >
                        Nota
                      </button>
                      <button
                        type="button"
                        onClick={() => setCart((c) => removeOne(c, p.id))}
                        aria-label={`Quitar un ${p.name}`}
                        className="grid size-11 place-items-center rounded-sm border border-bark text-xl font-bold focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        −
                      </button>
                      <span
                        aria-label={`${count} en espera`}
                        className="grid size-8 place-items-center rounded-sm bg-accent text-sm font-black text-paper"
                      >
                        {count}
                      </span>
                    </div>
                  )}
                </div>
                {mixing && mix && (
                  <MixEditor
                    combo={p}
                    mix={mix}
                    names={names}
                    onChange={(next) => setCart((c) => setMix(c, p.id, next))}
                  />
                )}
                {editing && (
                  <Field
                    label={`Nota para ${p.name}`}
                    hint={count > 1 ? `Vale para los ${count}.` : undefined}
                    value={note}
                    maxLength={MAX_NOTE_LENGTH}
                    placeholder="Sin pepinillos, bien cocida…"
                    autoFocus
                    onChange={(e) => setCart((c) => setNote(c, p.id, e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setNoteFor(null);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {send.error && (
        <p role="alert" className="font-bold text-danger">
          {send.error}
          {sentCount > 0 && ` Ya entraron ${sentCount}; lo que queda sigue en espera.`}
        </p>
      )}

      <ThumbBar>
        <ThumbButton
          onClick={() => navigate(tabPath, { state: { label } })}
          disabled={send.pending}
        >
          Cancelar
        </ThumbButton>
        <ThumbButton strong onClick={() => void send.run()} disabled={size === 0 || send.pending}>
          {send.pending ? 'Enviando…' : size === 0 ? 'Elige productos' : `Enviar ${size}`}
        </ThumbButton>
      </ThumbBar>
    </section>
  );
}
