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

export function searchItems<T extends { name: string }>(items: readonly T[], query: string): T[] {
  const wanted = plainName(query);
  return items.filter((i) => plainName(i.name).includes(wanted));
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
