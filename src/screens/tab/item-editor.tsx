import type { ItemView, ProductView } from '@/contract';
import { Button, Field } from '@/ui';
import { useMemo, useState } from 'react';
import { useAction } from '../../api/use-action';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { MAX_QUANTITY } from './cart';
import { hasChoices, mixFromItem, mixPayload, sameMix, type MixCounts } from './combo-mix';
import { MixEditor } from './mix-editor';

interface ItemEditorProps {
  item: ItemView;
  /** null = sin límite (caja con `core.items.modify`). */
  minutesLeft: number | null;
  onDone: () => void;
}

/** Cambiar cantidad o nota, o anular con motivo. La ventana la decide el servidor (403). */
export function ItemEditor({ item, minutesLeft, onDone }: ItemEditorProps) {
  const { api } = useAuth();
  const [quantity, setQuantity] = useState(item.quantity);
  const [note, setNote] = useState(item.note ?? '');
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const { data: products } = useResource('products', (signal) =>
    api.get<ProductView[]>('/api/core/products', { signal }),
  );
  const combo = products?.find((p) => p.id === item.productId && hasChoices(p));
  const names = useMemo(() => new Map((products ?? []).map((p) => [p.id, p.name])), [products]);
  const original = useMemo(() => (combo ? mixFromItem(combo, item) : null), [combo, item]);
  const [changedMix, setMix] = useState<MixCounts | null>(null);
  const mix = changedMix ?? original;

  const save = useAction(async () => {
    const nextNote = note.trim() === '' ? null : note.trim();
    const changes = {
      ...(quantity !== item.quantity ? { quantity } : {}),
      // Vacía = sin nota: el contrato acepta null para borrarla, no un texto vacío.
      ...(nextNote !== item.note ? { note: nextNote } : {}),
      ...(mix && original && !sameMix(mix, original) ? { choices: mixPayload(mix) } : {}),
    };
    if (Object.keys(changes).length > 0) await api.patch(`/api/core/items/${item.id}`, changes);
    onDone();
  });
  const voidItem = useAction(async () => {
    await api.post(`/api/core/items/${item.id}/void`, { reason: reason.trim() });
    onDone();
  });
  const error = save.error ?? voidItem.error;
  const busy = save.pending || voidItem.pending;

  return (
    <div className="flex flex-col gap-3 border-l-2 border-accent bg-sand/60 p-3">
      {minutesLeft !== null && (
        <p className="text-sm text-ink-soft">
          Puedes cambiarlo {minutesLeft} {minutesLeft === 1 ? 'minuto' : 'minutos'} más.
        </p>
      )}
      {voiding ? (
        <>
          <Field
            label="Motivo de la anulación"
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setVoiding(false)} disabled={busy}>
              Volver
            </Button>
            <Button onClick={() => void voidItem.run()} disabled={busy || reason.trim() === ''}>
              {voidItem.pending ? 'Anulando…' : 'Anular'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold">Cantidad</span>
            <Button
              variant="secondary"
              aria-label="Uno menos"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              disabled={busy || quantity <= 1}
            >
              −
            </Button>
            <output
              aria-live="polite"
              className="min-w-8 text-center text-lg font-bold tabular-nums"
            >
              {quantity}
            </output>
            <Button
              variant="secondary"
              aria-label="Uno más"
              onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))}
              disabled={busy || quantity >= MAX_QUANTITY}
            >
              +
            </Button>
          </div>
          {combo && mix && <MixEditor combo={combo} mix={mix} names={names} onChange={setMix} />}
          <Field
            label="Nota"
            value={note}
            maxLength={200}
            placeholder="Sin cebolla, bien frías…"
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="grid grid-cols-3 gap-2">
            <Button variant="quiet" onClick={() => setVoiding(true)} disabled={busy}>
              Anular
            </Button>
            <Button variant="secondary" onClick={onDone} disabled={busy}>
              Cerrar
            </Button>
            <Button onClick={() => void save.run()} disabled={busy}>
              {save.pending ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="font-bold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
