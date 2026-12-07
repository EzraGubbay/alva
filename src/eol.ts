// Line endings. The editor works on text with `\n` only; a file keeps whatever it had (`\n`, `\r\n`, a lone `\r`,
// or a mix), and saving must give every line the user did not touch its own ending back.

const BREAK = /\r\n|\r|\n/g;

/** Text as the editor holds it: every line ending is `\n`. */
export function normalize(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** The lines of a text and the ending of each; the last line's ending is `''`. */
function split(text: string): { lines: string[]; eols: string[] } {
  const lines: string[] = [];
  const eols: string[] = [];
  let last = 0;
  for (const match of text.matchAll(BREAK)) {
    lines.push(text.slice(last, match.index));
    eols.push(match[0]);
    last = match.index + match[0].length;
  }
  lines.push(text.slice(last));
  eols.push('');
  return { lines, eols };
}

/** The ending most lines of a file use; new lines get this one. */
function dominant(eols: string[]): string {
  const counts = new Map<string, number>();
  for (const eol of eols) if (eol) counts.set(eol, (counts.get(eol) ?? 0) + 1);
  let best = '\n';
  let most = 0;
  for (const [eol, count] of counts) {
    if (count > most) {
      best = eol;
      most = count;
    }
  }
  return best;
}

/**
 * Gives edited text (with `\n` endings) the line endings of the file it came from. Lines before and after the
 * edited region keep their own endings exactly; lines inside it get the file's usual ending.
 */
export function restore(original: string, edited: string): string {
  const from = split(original);
  const to = edited.split('\n');
  const usual = dominant(from.eols);
  const n = from.lines.length;
  const m = to.length;
  let prefix = 0;
  while (prefix < n && prefix < m && from.lines[prefix] === to[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && from.lines[n - 1 - suffix] === to[m - 1 - suffix]) suffix++;
  let out = '';
  for (let i = 0; i < m; i++) {
    out += to[i];
    if (i === m - 1) break;
    let eol: string | undefined;
    if (i < prefix) eol = from.eols[i];
    else if (i >= m - suffix) eol = from.eols[n - (m - i)];
    out += eol || usual;
  }
  return out;
}
