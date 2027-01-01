import type { StockMarginsView } from '@/contract/stock';
import { PriceLine, formatMoney } from '@/ui';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness, useSession } from '../../boot/contexts';
import { can } from '../../layout/nav';
import { Block } from '../../screens/admin/report-block';

/** Reportes: cuánto dejó lo vendido que tiene costo (Existencias). Solo quien ve costos. */
export function StockMarginsBlock({ month }: { month: string }) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const allowed = can(useSession(), 'stock.costs');
  const { data } = useResource(allowed ? `stock:margins:${month}` : null, (signal) =>
    api.get<StockMarginsView>(`/api/stock/report/margins?month=${month}`, { signal }),
  );
  if (!data || (data.items.length === 0 && data.withoutCost === 0)) return null;
  const money = (amount: string) => formatMoney(amount, business.currency);
  const losing = data.totalProfit.startsWith('-');
  return (
    <Block title="Ganancia de lo vendido">
      <p className="text-sm text-ink-soft">
        Precio del menú menos lo que costó, en lo que lleva existencias con costo.
      </p>
      {data.items.map((i) => (
        <PriceLine
          key={i.productId}
          name={i.name}
          price={money(i.profit)}
          detail={`${i.sold} vendidas × ${money(i.unitMargin)} cada una`}
        />
      ))}
      <div className="flex items-baseline justify-between border-t border-ink pt-1">
        <span className="font-bold">Ganancia</span>
        <span className={`font-bold tabular-nums ${losing ? 'text-danger' : 'text-accent'}`}>
          {money(data.totalProfit)}
        </span>
      </div>
      {data.withoutCost > 0 && (
        <p className="text-sm text-ink-soft">
          {data.withoutCost === 1
            ? '1 producto vendido no tiene costo todavía: anota su compra para verlo aquí.'
            : `${data.withoutCost} productos vendidos no tienen costo todavía: anota sus compras para verlos aquí.`}
        </p>
      )}
    </Block>
  );
}
