import type { StockItemView } from '@/contract/stock';
import { formatMoney } from '@/ui';
import { useBusiness } from '../../../boot/contexts';
import { costToMoney, eachText } from './stock-form';

/** "Cuesta Q12.50 y se vende a Q20.00: ganas Q7.50 cada una" o "Cuesta Q2.00 cada tira". */
export function CostLine({ item }: { item: StockItemView }) {
  const { business } = useBusiness();
  const money = (amount: string) => formatMoney(amount, business.currency);
  if (item.averageCost === null) return null;
  const cost = money(costToMoney(item.averageCost));
  if (item.price === null || item.unitMargin === null) {
    return (
      <span className="text-sm text-ink-soft">
        Cuesta {cost} {eachText(item.unit)}
      </span>
    );
  }
  const losing = item.unitMargin.startsWith('-');
  return (
    <span className="text-sm text-ink-soft">
      Cuesta {cost} y se vende a {money(item.price)}:{' '}
      <span className={losing ? 'text-danger' : 'text-ink'}>
        {losing ? `pierdes ${money(item.unitMargin.slice(1))}` : `ganas ${money(item.unitMargin)}`}
      </span>{' '}
      cada una
    </span>
  );
}
