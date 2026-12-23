/** The level index (from 0) asked for by `?level=N` (N from 1), or the first level for anything else. */
export function levelFromQuery(search: string, count: number): number {
  const n = Number(new URLSearchParams(search).get('level'));
  if (!Number.isInteger(n) || n < 1) return 0;
  return Math.min(n, count) - 1;
}
