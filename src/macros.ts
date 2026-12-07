/** The macros Alva ships with, for a window that has no macros file to read. */
export const DEFAULT_MACROS = [
  '\\newcommand{\\argmin}{\\operatorname*{arg\\,min}}',
  '\\newcommand{\\argmax}{\\operatorname*{arg\\,max}}',
  '\\newcommand{\\KL}{\\operatorname{KL}}',
].join('\n');

const DEFINITION = /^\\(?:re)?newcommand\s*\{?\\([A-Za-z]+)\}?\s*(?:\[\d\])?\s*\{/;

function balanced(line: string): boolean {
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '{') depth++;
    else if (line[i] === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

/**
 * The usable definitions in a macros file: one `\newcommand` or `\renewcommand` per line. A line that is not a
 * complete definition is left out, so one mistake never breaks the rest.
 */
export function macroDefinitions(tex: string): { names: string[]; block: string } {
  const names: string[] = [];
  const lines: string[] = [];
  for (const raw of tex.split(/\r?\n/)) {
    const line = raw.replace(/(?<!\\)%.*$/, '').trim();
    const match = DEFINITION.exec(line);
    if (!match || !balanced(line) || !line.endsWith('}')) continue;
    names.push(match[1] as string);
    lines.push(line);
  }
  return { names, block: lines.join('\n') };
}

/** The TeX names Quire's editor suggests after a backslash. */
export const COMMON_TEX = [
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'theta', 'lambda', 'mu', 'sigma', 'phi', 'omega', 'frac', 'sqrt',
  'sum', 'prod', 'int', 'partial', 'nabla', 'infty', 'cdot', 'times', 'leq', 'geq', 'neq', 'approx', 'sim', 'mathbb',
  'mathcal', 'mathbf', 'mathrm', 'text', 'left', 'right', 'begin', 'end', 'hat', 'bar', 'tilde', 'vec', 'log', 'exp',
  'min', 'max', 'argmin', 'argmax', 'operatorname', 'mathbb{E}', 'KL',
];
