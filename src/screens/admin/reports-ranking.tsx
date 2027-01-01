import type { ProductSalesRow, TopExpenseRow } from '@/contract';
import { PriceLine, formatMoney } from '@/ui';
import { useResource } from '../../api/use-resource';
import { useAuth } from '../../auth/auth-provider';
import { useBusiness } from '../../boot/contexts';
import { Block } from './report-block';
import { rankingOf } from './ranking';

const sold = (quantity: number) =>
  quantity === 0
    ? 'No se vendió este mes'
    : `${quantity} ${quantity === 1 ? 'vendido' : 'vendidos'}`;

/** Lo que más se vende y lo que menos (también lo que no se vendió nada). */
export function ProductRanking({ month }: { month: string }) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const { data } = useResource(`report:products:${month}`, (signal) =>
    api.get<ProductSalesRow[]>(`/api/core/reports/products?month=${month}`, { signal }),
  );
  if (!data) return null;
  const { top, bottom } = rankingOf(data);
  const line = (p: ProductSalesRow) => (
    <PriceLine
      key={p.productId}
      name={p.name}
      price={formatMoney(p.amount, business.currency)}
      detail={sold(p.quantity)}
    />
  );
  return (
    <>
      <Block title="Lo más vendido">
        {top.length === 0 ? <p className="text-ink-soft">Sin ventas este mes.</p> : top.map(line)}
      </Block>
      {bottom.length > 0 && <Block title="Lo que menos se vende">{bottom.map(line)}</Block>}
    </>
  );
}

/** Los gastos más grandes del mes, uno por uno. */
export function TopExpenses({ month }: { month: string }) {
  const { api } = useAuth();
  const { business } = useBusiness();
  const { data } = useResource(`report:top-expenses:${month}`, (signal) =>
    api.get<TopExpenseRow[]>(`/api/core/reports/top-expenses?month=${month}`, { signal }),
  );
  if (!data || data.length === 0) return null;
  return (
    <Block title="Gastos más grandes">
      {data.map((e) => (
        <PriceLine
          key={e.id}
          name={e.description}
          price={formatMoney(e.amount, business.currency)}
          detail={[e.category, e.supplier].filter(Boolean).join(' · ')}
        />
      ))}
    </Block>
  );
}
