const MONEY_PATTERN = /^-?\d{1,10}\.\d{2}$/;
const formatters = new Map<string, Intl.NumberFormat>();

function formatterFor(currency: string): Intl.NumberFormat {
  let formatter = formatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('es-GT', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    formatters.set(currency, formatter);
  }
  return formatter;
}

/**
 * Muestra un monto del servidor ("40.00") en la moneda del negocio: "Q40.00".
 * Intl recibe el string tal cual (decimal exacto): aqui no se suma ni se redondea nada.
 */
export function formatMoney(amount: string, currency: string): string {
  if (!MONEY_PATTERN.test(amount)) throw new RangeError(`Invalid money amount: ${amount}`);
  // es-GT separa simbolo y cifra con un espacio duro; el menu escribe Q40.00.
  return formatterFor(currency)
    .formatToParts(amount as Intl.StringNumericLiteral)
    .filter((part) => !(part.type === 'literal' && part.value.trim() === ''))
    .map((part) => part.value)
    .join('');
}
