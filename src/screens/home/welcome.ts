/** Saludo por la hora del dispositivo: la noche sigue hasta las 6 (el negocio cierra tarde). */
export function greeting(hour: number): string {
  if (hour >= 6 && hour < 12) return 'Buenos días';
  if (hour >= 12 && hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

/** Solo el nombre de pila: "Ana María López" saluda a Ana. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

const HINTS: Readonly<Record<string, string>> = {
  '/pedidos': 'Pedidos nuevos, apartados y lo que falta cobrar.',
  '/mesas': 'Qué mesas están libres; desde aquí abres una cuenta.',
  '/tabs': 'Las cuentas abiertas: agrega pedidos o revisa lo que va.',
  '/preparacion': 'Lo que falta preparar, en orden de llegada.',
  '/caja': 'Abre la jornada, cobra y haz el corte.',
  '/negocio/existencias/bodega': 'Anota lo que hace falta comprar.',
  '/negocio': 'Productos, personal, gastos y reportes.',
};

/** Qué hay en cada pestaña, en palabras del personal; una pestaña nueva sin frase va sola. */
export function entryHint(href: string): string | null {
  return HINTS[href] ?? null;
}
