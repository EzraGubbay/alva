// Find in the Reading view. Matches are painted with the browser's highlight registry, so the document itself is
// never touched.

export interface ReadingFind {
  open(): void;
  close(): void;
  next(by?: number): void;
  /** Searches again: the document on screen has changed. */
  refresh(): void;
}

const supported = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

export function createReadingFind(host: HTMLElement, body: () => HTMLElement | null): ReadingFind {
  const bar = document.createElement('div');
  bar.className = 'alva-find';
  bar.hidden = true;
  const input = Object.assign(document.createElement('input'), { type: 'search', placeholder: 'Find', spellcheck: false });
  input.setAttribute('aria-label', 'Find');
  const count = document.createElement('span');
  const button = (label: string, title: string, act: () => void) => {
    const el = Object.assign(document.createElement('button'), { type: 'button', textContent: label, title });
    el.addEventListener('click', act);
    return el;
  };
  let matches: Range[] = [];
  let at = -1;

  function paint() {
    if (!supported) return;
    CSS.highlights.delete('alva-find');
    CSS.highlights.delete('alva-find-current');
    if (matches.length === 0) return;
    CSS.highlights.set('alva-find', new Highlight(...matches));
    const current = matches[at];
    if (current) CSS.highlights.set('alva-find-current', new Highlight(current));
  }

  function search(keep: boolean) {
    matches = [];
    const root = body();
    const wanted = input.value.toLowerCase();
    if (root && wanted) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.nodeValue ?? '').toLowerCase();
        for (let i = text.indexOf(wanted); i !== -1; i = text.indexOf(wanted, i + wanted.length)) {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + wanted.length);
          matches.push(range);
        }
      }
    }
    at = matches.length === 0 ? -1 : keep ? Math.min(Math.max(at, 0), matches.length - 1) : 0;
    show();
  }

  function show() {
    count.textContent = input.value === '' ? '' : matches.length === 0 ? 'No matches' : `${at + 1} of ${matches.length}`;
    paint();
    const current = matches[at];
    if (!current) return;
    const box = current.getBoundingClientRect();
    const frame = host.getBoundingClientRect();
    if (box.top < frame.top + 60 || box.bottom > frame.bottom - 20) host.scrollTop += box.top - frame.top - frame.height / 3;
  }

  const api: ReadingFind = {
    open() {
      bar.hidden = false;
      input.focus();
      input.select();
      search(true);
    },
    close() {
      bar.hidden = true;
      matches = [];
      paint();
    },
    next(by = 1) {
      if (bar.hidden) return api.open();
      if (matches.length === 0) return;
      at = (at + by + matches.length) % matches.length;
      show();
    },
    refresh() {
      if (!bar.hidden) search(true);
    },
  };

  input.addEventListener('input', () => search(false));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') api.next(event.shiftKey ? -1 : 1);
    else if (event.key === 'Escape') api.close();
    else return;
    event.preventDefault();
  });
  bar.append(input, count, button('‹', 'Previous', () => api.next(-1)), button('›', 'Next', () => api.next(1)), button('×', 'Close', api.close));
  host.parentElement?.insertBefore(bar, host);
  return api;
}
