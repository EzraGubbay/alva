/**
 * Runs `attempt` until it succeeds, at most `times` times. Resolves with the value and the messages of the attempts
 * that failed before it, so a retried measurement never looks like a clean one. Rejects with every message when all
 * attempts fail.
 */
export async function retry(times, attempt) {
  const failures = [];
  for (;;) {
    try {
      return { value: await attempt(), failures };
    } catch (err) {
      failures.push(err.message);
      if (failures.length >= times) throw new Error(failures.join('; '));
    }
  }
}
