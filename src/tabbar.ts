// The strip of tabs in the window's top bar.

export interface TabInfo {
  id: number;
  name: string;
  /** Shown as a tooltip. */
  path: string | null;
  dirty: boolean;
  active: boolean;
}

export interface TabBarEvents {
  select(id: number): void;
  close(id: number): void;
  /** The tab `id` was dragged to position `index`. */
  move(id: number, index: number): void;
}

export function createTabBar(host: HTMLElement, events: TabBarEvents) {
  let drag: { id: number; startX: number; moved: boolean } | null = null;

  host.addEventListener('pointerdown', (event) => {
    const tab = (event.target as Element).closest<HTMLElement>('.tab');
    if (!tab || event.button !== 0 || (event.target as Element).closest('.tab-close')) return;
    drag = { id: Number(tab.dataset.id), startX: event.clientX, moved: false };
    events.select(drag.id);
  });

  window.addEventListener('pointermove', (event) => {
    if (!drag) return;
    if (!drag.moved && Math.abs(event.clientX - drag.startX) < 6) return;
    drag.moved = true;
    // The dragged tab takes the place of whichever tab the pointer is over.
    const tabs = [...host.querySelectorAll<HTMLElement>('.tab')];
    const index = tabs.findIndex((tab) => {
      const box = tab.getBoundingClientRect();
      return event.clientX >= box.left && event.clientX < box.right;
    });
    const from = tabs.findIndex((tab) => Number(tab.dataset.id) === drag?.id);
    if (index !== -1 && index !== from) events.move(drag.id, index);
  });

  window.addEventListener('pointerup', () => {
    drag = null;
  });

  host.addEventListener('click', (event) => {
    const close = (event.target as Element).closest('.tab-close');
    const tab = close?.closest<HTMLElement>('.tab');
    if (tab) events.close(Number(tab.dataset.id));
  });

  // A middle click closes a tab, as in a browser.
  host.addEventListener('auxclick', (event) => {
    const tab = (event.target as Element).closest<HTMLElement>('.tab');
    if (tab && event.button === 1) events.close(Number(tab.dataset.id));
  });

  return {
    render(tabs: TabInfo[]) {
      const nodes = tabs.map((info) => {
        const tab = document.createElement('div');
        tab.className = 'tab';
        tab.dataset.id = String(info.id);
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(info.active));
        if (info.active) tab.setAttribute('aria-current', 'page');
        if (info.dirty) tab.dataset.dirty = 'true';
        tab.title = info.path ?? info.name;
        const name = document.createElement('span');
        name.className = 'tab-name';
        name.textContent = info.name;
        const close = document.createElement('button');
        close.className = 'tab-close';
        close.type = 'button';
        close.tabIndex = -1;
        close.setAttribute('aria-label', `Close ${info.name}`);
        tab.append(name, close);
        return tab;
      });
      host.replaceChildren(...nodes);
      host.querySelector('.tab[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
  };
}
