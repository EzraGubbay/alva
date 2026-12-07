const sorted = (xs) => [...xs].sort((a, b) => a - b);

export function median(xs) {
  if (xs.length === 0) return NaN;
  const s = sorted(xs);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The 95th percentile by nearest rank: the smallest sample that at least 95% of samples do not exceed. */
export function p95(xs) {
  if (xs.length === 0) return NaN;
  return sorted(xs)[Math.ceil(0.95 * xs.length) - 1];
}

/**
 * FAIL when the p95 is over the limit (or there is nothing to judge); OVER TARGET when the median is over the
 * target, or the p95 where the target is itself a p95; otherwise PASS.
 */
export function verdict(stat, { target, limit }, usesP95ForTarget = false) {
  if (!(stat.p95 <= limit)) return 'FAIL';
  return (usesP95ForTarget ? stat.p95 : stat.median) > target ? 'OVER TARGET' : 'PASS';
}
