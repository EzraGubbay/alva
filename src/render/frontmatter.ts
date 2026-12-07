export interface SplitDocument {
  /** The text between the fences, or null when the file has no front matter. */
  frontMatter: string | null;
  body: string;
}

/**
 * Cuts YAML front matter off a document. It counts only at the very start of the file: the first line is exactly
 * `---`, and a later line is exactly `---` or `...`. Anything else is ordinary Markdown.
 */
export function splitFrontMatter(md: string): SplitDocument {
  const open = /^---[ \t]*\r?\n/.exec(md);
  if (!open) return { frontMatter: null, body: md };
  const close = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;
  const rest = md.slice(open[0].length);
  const end = close.exec(rest);
  if (!end) return { frontMatter: null, body: md };
  return {
    frontMatter: rest.slice(0, end.index).replace(/\r?\n$/, ''),
    body: rest.slice(end.index + end[0].length),
  };
}
