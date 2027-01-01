import type { StockItemView } from '@/contract/stock';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useSession } from '../../boot/contexts';
import { can } from '../../layout/nav';
import { CostLine } from '../../screens/admin/stock/cost-line';

const CostsContext = createContext<ReadonlyMap<string, StockItemView> | null>(null);

/** Pantalla de productos: trae los costos de Existencias una sola vez (solo quien ve costos). */
export function StockProductsProvider({ children }: { children: ReactNode }) {
  const { api } = useAuth();
  const allowed = can(useSession(), 'stock.costs');
  const { data } = useResource(allowed ? 'stock:items' : null, (signal) =>
    api.get<StockItemView[]>('/api/stock/items', { signal }),
  );
  const byProduct = useMemo(
    () => new Map((data ?? []).filter((i) => i.kind === 'product').map((i) => [i.id, i])),
    [data],
  );
  return <CostsContext.Provider value={byProduct}>{children}</CostsContext.Provider>;
}

/** Debajo del precio: cuánto cuesta y cuánto se gana, si el producto lleva existencias con costo. */
export function StockProductSlot({ productId }: { productId: string }) {
  const item = useContext(CostsContext)?.get(productId);
  return item ? <CostLine item={item} /> : null;
}
