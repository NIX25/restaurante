import type { ProductView } from '@/contract';

export type GroupId = 'combos' | 'food' | 'drinks';

export interface ProductGroup {
  id: GroupId;
  label: string;
  products: ProductView[];
}

/** Sin tildes ni mayúsculas: "cafe" encuentra "Café". */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Productos activos (o los desactivados, para el dueño), en tres grupos: combos, comida, bebidas. */
export function productGroups(
  products: readonly ProductView[],
  query = '',
  active = true,
): ProductGroup[] {
  const needle = fold(query.trim());
  const listed = products.filter(
    (p) => p.active === active && (!needle || fold(p.name).includes(needle)),
  );
  return [
    { id: 'combos', label: 'Combos', products: listed.filter((p) => p.isCombo) },
    {
      id: 'food',
      label: 'Comida',
      products: listed.filter((p) => !p.isCombo && p.category === 'food'),
    },
    {
      id: 'drinks',
      label: 'Bebidas',
      products: listed.filter((p) => !p.isCombo && p.category === 'drinks'),
    },
  ];
}
