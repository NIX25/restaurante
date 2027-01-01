/**
 * Splits `totalCents` over `weights` in proportion, in whole cents, so the parts always add up to
 * the total (largest remainder; ties go to the earlier weight). All-zero weights give all zeros.
 */
export function allocateProportionally(totalCents: number, weights: readonly number[]): number[] {
  const weightSum = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  if (weightSum === 0n || totalCents <= 0) return weights.map(() => 0);
  const total = BigInt(totalCents);
  const shares = weights.map((weight, index) => {
    const product = total * BigInt(weight);
    return { index, floor: product / weightSum, remainder: product % weightSum };
  });
  const missing = Number(total - shares.reduce((sum, share) => sum + share.floor, 0n));
  const bumped = new Set(
    [...shares]
      .sort((a, b) =>
        a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
      )
      .slice(0, missing)
      .map((share) => share.index),
  );
  return shares.map((share) => Number(share.floor) + (bumped.has(share.index) ? 1 : 0));
}
