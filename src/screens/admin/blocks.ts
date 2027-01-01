/** "30, 60" → [30, 60]; null si algo no es un número de minutos válido. */
export function parseBlocks(raw: string): number[] | null {
  const parts = raw
    .split(/[,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 6) return null;
  const minutes = parts.map(Number);
  return minutes.every((m) => Number.isInteger(m) && m >= 5 && m <= 600)
    ? [...new Set(minutes)].sort((a, b) => a - b)
    : null;
}
