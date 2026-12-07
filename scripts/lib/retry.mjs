/** Runs `attempt` until it succeeds, at most `times` times, and rethrows the last failure. */
export async function retry(times, attempt) {
  for (let i = 1; ; i++) {
    try {
      return await attempt();
    } catch (err) {
      if (i >= times) throw err;
    }
  }
}
