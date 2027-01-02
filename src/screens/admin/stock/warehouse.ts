// Bodega: buscar en la lista y avisar de nombres parecidos antes de crear un artículo repetido.

/** Sin tildes, mayúsculas ni espacios de más: "  Limón " y "limon" son lo mismo. */
export function plainName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** Cuántas letras hay que cambiar, poner o quitar para pasar de una palabra a la otra. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        (row[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

/** Menor = más cerca; Infinity = no se parecen. Las palabras cortas no admiten errores. */
function wordDistance(wanted: string, own: string): number {
  if (own === wanted) return 0;
  if (own.startsWith(wanted)) return 1;
  if (own.includes(wanted)) return 2;
  const allowed = wanted.length < 4 ? 0 : wanted.length < 7 ? 1 : 2;
  const typos = Math.min(
    editDistance(wanted, own),
    editDistance(wanted, own.slice(0, wanted.length)),
  );
  return typos <= allowed ? 2 + typos : Infinity;
}

/** Lo que más se parece a lo escrito, primero; aguanta tildes, plurales y errores de dedo. */
export function closestItems<T extends { name: string }>(
  items: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const all = plainName(query).split(' ');
  const long = all.filter((w) => w.length > 2);
  const wanted = long.length > 0 ? long : all;
  return items
    .map((item) => {
      const own = plainName(item.name).split(' ');
      const distance = wanted.reduce(
        (sum, w) => sum + Math.min(...own.map((o) => wordDistance(w, o))),
        0,
      );
      return { item, distance };
    })
    .filter((m) => m.distance < Infinity)
    .sort((a, b) => a.distance - b.distance || a.item.name.length - b.item.name.length)
    .slice(0, limit)
    .map((m) => m.item);
}

// Plural simple, para que "tomates" encuentre "tomate"; las palabras de enlace no cuentan.
const words = (text: string) =>
  plainName(text)
    .split(' ')
    .filter((w) => w.length > 2)
    .map((w) => w.replace(/(?<=[^aeiou])es$|s$/, '').replace(/e$/, ''));

/** Artículos que podrían ser el mismo: igual sin tildes ni plural, o todas las palabras de uno en el otro. */
export function similarItems<T extends { name: string }>(items: readonly T[], name: string): T[] {
  const wanted = words(name);
  if (wanted.length === 0) return items.filter((i) => plainName(i.name) === plainName(name));
  return items.filter((i) => {
    const own = words(i.name);
    if (own.length === 0) return false;
    const [few, many] = own.length < wanted.length ? [own, wanted] : [wanted, own];
    return few.every((w) => many.includes(w));
  });
}
