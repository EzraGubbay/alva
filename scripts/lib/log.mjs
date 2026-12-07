import { existsSync, readFileSync } from 'node:fs';

const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);

export function countLines(file) {
  return lines(file).length;
}

/**
 * Waits for the app to append a report after the `linesBefore` already in the log, and returns it parsed. Rejects
 * after `timeoutMs`: the app reports only once a frame is painted, which never happens while its window is hidden
 * or the display is asleep.
 */
export async function waitForLine(file, linesBefore, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const all = lines(file);
    if (all.length > linesBefore) return JSON.parse(all[linesBefore]);
    if (Date.now() >= deadline) throw new Error(`no paint report within ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
