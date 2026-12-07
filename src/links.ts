export type LinkTarget =
  | { kind: 'external'; url: string }
  | { kind: 'anchor'; id: string }
  | { kind: 'wiki'; name: string }
  | { kind: 'file'; href: string }
  | { kind: 'none' };

const EXTERNAL = /^(?:https?|mailto):/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** What following a link in a document should do. Only web and mail addresses ever leave the app. */
export function classifyLink(link: { href: string | null; wikilink: string | null }): LinkTarget {
  if (link.wikilink) return { kind: 'wiki', name: link.wikilink };
  const href = link.href?.trim() ?? '';
  if (href === '' || href === '#') return { kind: 'none' };
  if (href.startsWith('#wiki:')) return { kind: 'wiki', name: decode(href.slice('#wiki:'.length)) };
  if (href.startsWith('#')) return { kind: 'anchor', id: decode(href.slice(1)) };
  if (EXTERNAL.test(href)) return { kind: 'external', url: href };
  if (HAS_SCHEME.test(href)) return { kind: 'none' };
  return { kind: 'file', href };
}
