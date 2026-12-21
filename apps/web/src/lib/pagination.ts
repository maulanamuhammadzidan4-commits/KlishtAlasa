/**
 * Computes a valid 0-based page offset given current `offset`, page `limit`,
 * and server-reported `total` item count.
 */
export function clampPageOffset(
  offset: number,
  limit: number,
  total: number,
): number {
  if (offset <= 0 || total <= 0 || limit <= 0) {
    return 0;
  }
  if (offset >= total) {
    return Math.floor((total - 1) / limit) * limit;
  }
  return offset;
}
