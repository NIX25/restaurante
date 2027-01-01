import type { ProductView } from '@/contract';

/** `combos` o el id de una categoría del negocio. */
export type GroupId = string;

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

/**
 * Productos activos (o los desactivados, para el dueño) agrupados: primero los combos, luego una
 * sección por categoría del negocio, en su orden. Los grupos vacíos no salen.
 */
export function productGroups(
  products: readonly ProductView[],
  query = '',
  active = true,
): ProductGroup[] {
  const needle = fold(query.trim());
  const listed = products.filter(
    (p) => p.active === active && (!needle || fold(p.name).includes(needle)),
  );
  const combos = listed.filter((p) => p.isCombo);
  const byCategory = new Map<string, ProductGroup & { sort: number }>();
  for (const p of listed.filter((x) => !x.isCombo)) {
    const group = byCategory.get(p.categoryId) ?? {
      id: p.categoryId,
      label: p.category,
      sort: p.categorySort,
      products: [],
    };
    group.products.push(p);
    byCategory.set(p.categoryId, group);
  }
  const categories = [...byCategory.values()]
    .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, 'es'))
    .map(({ id, label, products: items }) => ({ id, label, products: items }));
  return [
    ...(combos.length > 0 ? [{ id: 'combos', label: 'Combos', products: combos }] : []),
    ...categories,
  ];
}
