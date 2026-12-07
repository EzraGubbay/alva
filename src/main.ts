// The window: tabs, the views of the active tab, and everything the menu bar can ask for.
import type { EditorState, Text } from '@codemirror/state';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { reportFailure, reportOpen, runProbe, runSwitch, runTyping, type Via } from './bench';
import { type DocumentFile, nameOf, type OpenPayload, readBoot, readPayload } from './boot';
import { createEditor, createState, editorEvents } from './editor';
import { normalize, restore } from './eol';
import type { LinkTarget } from './links';
import { setMacros, typeset } from './math';
import { drawDiagrams } from './mermaid';
import { epochNow } from './paint';
import { renderer } from './render/client';
import { createTabBar } from './tabbar';
import { createTheme, type ThemeSetting } from './theme';
import { createReadingView } from './views/reading';

declare global {
  interface Window {
    __ALVA_BOOT__?: unknown;
  }
}

type Mode = 'reading' | 'raw';

interface Tab {
  id: number;
  path: string | null;
  /** The editor's state for this document: text, selection and undo history. */
  state: EditorState;
  /** The document as it was last read from or written to disk, to tell whether there are unsaved changes. */
  saved: Text;
  /** The file's text with its own line endings, so saving can give untouched lines theirs back. */
  original: string;
  bom: boolean;
  readOnly: boolean;
  mode: Mode;
  scroll: Record<Mode, number>;
  /** The file changed on disk while this tab had unsaved changes; the user has not chosen yet. */
  changedOnDisk: boolean;
}

const start = epochNow();
const inTauri = '__TAURI_INTERNALS__' in window;
const call = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  inTauri ? invoke<T>(command, args) : Promise.reject(new Error('not running in the app'));

const editorHost = document.getElementById('editor') as HTMLElement;
const readingHost = document.getElementById('reading') as HTMLElement;
const notice = document.getElementById('notice') as HTMLElement;

const boot = readBoot(window);
const macrosPath = boot.macrosPath;
if (boot.macros !== null) setMacros(boot.macros);

let tabs: Tab[] = [];
let active: Tab | null = null;
let nextId = 1;
let message = '';
let textScale = 1;

const editor = createEditor(editorHost);
const reading = createReadingView(readingHost, (target) => void follow(target), [
  (root, rendered, current) => (rendered.hasMath ? typeset(root, current) : undefined),
  (root, rendered, current) => (rendered.hasMermaid ? drawDiagrams(root, current) : undefined),
  loadImages,
]);
const tabBar = createTabBar(document.getElementById('tabs') as HTMLElement, {
  select: (id) => void activate(tabs.find((tab) => tab.id === id) ?? null),
  close: (id) => void closeTab(tabs.find((tab) => tab.id === id) ?? null),
  move(id, index) {
    const from = tabs.findIndex((tab) => tab.id === id);
    if (from === -1) return;
    const [tab] = tabs.splice(from, 1);
    if (tab) tabs.splice(index, 0, tab);
    renderTabs();
  },
});
// Diagrams are drawn in the theme's colours, so they are drawn again when it changes.
const theme = createTheme(boot.settings.theme, () => void showReading(false));

const isDirty = (tab: Tab) => !tab.state.doc.eq(tab.saved);
const textOf = (tab: Tab) => tab.state.doc.toString();

function newTab(file: DocumentFile | null): Tab {
  const state = createState(normalize(file?.text ?? ''));
  const tab: Tab = {
    id: nextId++,
    path: file?.path ?? null,
    state,
    saved: state.doc,
    original: file?.text ?? '',
    bom: file?.bom ?? false,
    readOnly: file?.readOnly ?? false,
    // A file opens rendered. An empty new document opens ready for typing.
    mode: file ? 'reading' : 'raw',
    scroll: { reading: 0, raw: 0 },
    changedOnDisk: false,
  };
  tabs.push(tab);
  return tab;
}

function renderTabs() {
  tabBar.render(
    tabs.map((tab) => ({
      id: tab.id,
      name: nameOf(tab.path),
      path: tab.path,
      dirty: isDirty(tab),
      active: tab === active,
    })),
  );
  document.title = active ? nameOf(active.path) : 'Alva';
}

function renderNotice() {
  notice.replaceChildren();
  const say = (text: string) => notice.append(Object.assign(document.createElement('span'), { textContent: text }));
  const button = (label: string, act: () => void) => {
    const el = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    el.addEventListener('click', act);
    notice.append(el);
  };
  const tab = active;
  if (tab?.changedOnDisk) {
    say('This file has changed on disk.');
    button('Reload', () => void reload(tab, true));
    button('Keep mine', () => {
      tab.changedOnDisk = false;
      renderNotice();
    });
  } else if (message) {
    say(message);
    button('Dismiss', () => {
      message = '';
      renderNotice();
    });
  } else if (tab?.readOnly) {
    say('This file is not UTF-8 text. It can be read here, and saved only as a new file.');
  }
  notice.hidden = notice.childElementCount === 0;
}

function tellUser(text: string) {
  message = text;
  renderNotice();
}

const watch = () => void call('set_watched', { paths: tabs.flatMap((tab) => (tab.path ? [tab.path] : [])) }).catch(() => {});

/** Remembers where the active tab's views are scrolled to, before something else is shown. */
function keepScroll() {
  if (!active) return;
  active.scroll.raw = editor.scrollDOM.scrollTop;
  if (!readingHost.hidden) active.scroll.reading = readingHost.scrollTop;
}

/** Renders the active tab into the Reading view. What is on screen stays until the new document is ready. */
async function showReading(restoreScroll: boolean): Promise<void> {
  const tab = active;
  if (!tab || tab.mode !== 'reading') return;
  try {
    const rendered = await renderer.render(textOf(tab));
    if (!rendered || tab !== active || tab.mode !== 'reading') return;
    const settled = reading.show(rendered);
    readingHost.hidden = false;
    editorHost.hidden = true;
    if (restoreScroll) readingHost.scrollTop = tab.scroll.reading;
    await settled;
  } catch (err) {
    tellUser(`Could not render this document: ${err instanceof Error ? err.message : String(err)}`);
    if (boot.bench) void reportFailure(message);
  }
}

function showRaw(tab: Tab) {
  editorHost.hidden = false;
  readingHost.hidden = true;
  editor.requestMeasure();
  // The editor can only place its scroll once it has been laid out.
  requestAnimationFrame(() => {
    if (tab === active) editor.scrollDOM.scrollTop = tab.scroll.raw;
  });
  editor.focus();
}

/** Makes a tab the one on screen. */
async function activate(tab: Tab | null): Promise<void> {
  if (tab === active) return;
  keepScroll();
  active = tab;
  renderTabs();
  renderNotice();
  if (!tab) return;
  editor.setState(tab.state);
  if (tab.mode === 'raw') showRaw(tab);
  else await showReading(true);
}

/** Switches the active tab between its views, keeping the place in the document. */
async function setMode(mode: Mode): Promise<void> {
  const tab = active;
  if (!tab || tab.mode === mode) return;
  keepScroll();
  const scroller = tab.mode === 'raw' ? editor.scrollDOM : readingHost;
  const range = scroller.scrollHeight - scroller.clientHeight;
  const fraction = range > 0 ? scroller.scrollTop / range : 0;
  tab.mode = mode;
  if (mode === 'raw') {
    showRaw(tab);
    requestAnimationFrame(() => {
      const el = editor.scrollDOM;
      el.scrollTop = fraction * (el.scrollHeight - el.clientHeight);
    });
  } else {
    await showReading(false);
    readingHost.scrollTop = fraction * (readingHost.scrollHeight - readingHost.clientHeight);
  }
}

function setTextScale(scale: number) {
  textScale = Math.min(1.6, Math.max(0.85, Math.round(scale * 100) / 100));
  const root = document.documentElement.style;
  root.setProperty('--alva-text-scale', String(textScale));
  root.setProperty('--folio-text-body', `${(17.5 * textScale).toFixed(2)}px`);
  root.setProperty('--folio-text-h1', `${(30 * textScale).toFixed(2)}px`);
  root.setProperty('--folio-text-h2', `${(21 * textScale).toFixed(2)}px`);
  root.setProperty('--folio-text-h3', `${(17 * textScale).toFixed(2)}px`);
}

function changeTextScale(scale: number) {
  setTextScale(scale);
  void call('set_text_scale', { scale: textScale }).catch(() => {});
}

/** Shows files Rust has read: each in its own tab, or in the tab that already has it. The last one gets focus. */
async function openFiles(payload: OpenPayload): Promise<void> {
  if (payload.errors.length > 0) tellUser(payload.errors.join(' '));
  let focus: Tab | null = null;
  // A window that holds nothing but an untouched empty document gives its place to the first real file.
  const blank = tabs.length === 1 && tabs[0] && !tabs[0].path && !isDirty(tabs[0]) ? tabs[0] : null;
  for (const file of payload.files) {
    const existing = tabs.find((tab) => tab.path === file.path);
    if (existing) {
      if (!isDirty(existing)) adopt(existing, file);
      focus = existing;
    } else {
      focus = newTab(file);
    }
  }
  if (blank && focus && focus !== blank) tabs = tabs.filter((tab) => tab !== blank);
  if (tabs.length === 0) focus = newTab(null);
  watch();
  if (focus === active && focus) {
    renderTabs();
    await showReading(false);
  } else if (focus) {
    await activate(focus);
  }
}

/** Replaces a tab's text with what is on disk now. */
function adopt(tab: Tab, file: DocumentFile) {
  const text = normalize(file.text);
  tab.original = file.text;
  tab.bom = file.bom;
  tab.readOnly = file.readOnly;
  tab.changedOnDisk = false;
  if (text === textOf(tab)) {
    tab.saved = tab.state.doc;
    return;
  }
  // A change like any other, so the place in the document and the undo history are kept.
  const change = { changes: { from: 0, to: tab.state.doc.length, insert: text } };
  if (tab === active) {
    editor.dispatch(change);
    tab.state = editor.state;
  } else {
    tab.state = tab.state.update(change).state;
  }
  tab.saved = tab.state.doc;
}

async function reload(tab: Tab, force: boolean): Promise<void> {
  if (!tab.path) return;
  if (isDirty(tab) && !force) {
    tab.changedOnDisk = true;
    if (tab === active) renderNotice();
    return;
  }
  try {
    adopt(tab, await call<DocumentFile>('read_document', { path: tab.path }));
  } catch {
    // The file is gone or unreadable for the moment. What is open stays as it is.
    return;
  }
  renderTabs();
  renderNotice();
  if (tab === active) await showReading(false);
}

/** Saves a tab. Resolves false when the user cancelled or the file could not be written. */
async function save(tab: Tab, saveAs = false): Promise<boolean> {
  let path = tab.path;
  if (!path || saveAs || tab.readOnly) {
    path = await call<string | null>('pick_save_path', { suggested: tab.path });
    if (!path) return false;
  }
  const edited = textOf(tab);
  try {
    const file = await call<DocumentFile>('save_document', {
      path,
      text: restore(tab.original, edited),
      bom: tab.bom,
    });
    // Typing may have gone on while the file was being written: only what was written counts as saved.
    const doc = tab.state.doc;
    tab.saved = doc.toString() === edited ? doc : createState(edited).doc;
    tab.path = file.path;
    tab.original = file.text;
    tab.readOnly = false;
    tab.changedOnDisk = false;
  } catch (err) {
    tellUser(String(err));
    return false;
  }
  renderTabs();
  renderNotice();
  watch();
  return true;
}

/** Asks about unsaved changes. Resolves false when the tab must stay open. */
async function mayClose(tab: Tab): Promise<boolean> {
  if (!isDirty(tab)) return true;
  await activate(tab);
  const answer = await call<string>('confirm_close', { name: nameOf(tab.path) });
  if (answer === 'save') return save(tab);
  return answer === 'discard';
}

async function closeTab(tab: Tab | null): Promise<void> {
  if (!tab || !(await mayClose(tab))) return;
  const index = tabs.indexOf(tab);
  tabs = tabs.filter((other) => other !== tab);
  watch();
  if (tabs.length === 0) {
    active = null;
    // Closing the last tab closes the window, as in other tabbed Mac apps.
    await call('close_window').catch(() => {});
    return;
  }
  if (tab === active) {
    active = null;
    await activate(tabs[Math.min(index, tabs.length - 1)] ?? null);
  } else {
    renderTabs();
  }
}

/** The window was asked to close (or the app to quit): every tab with unsaved changes gets its question first. */
async function closeWindow(quit: boolean): Promise<void> {
  for (const tab of [...tabs]) {
    if (!(await mayClose(tab))) {
      if (quit) await call('cancel_quit').catch(() => {});
      return;
    }
  }
  await call('close_window').catch(() => {});
}

function step(by: number) {
  if (!active || tabs.length < 2) return;
  const index = (tabs.indexOf(active) + by + tabs.length) % tabs.length;
  void activate(tabs[index] ?? null);
}

async function follow(target: LinkTarget): Promise<void> {
  if (target.kind === 'external') return void openUrl(target.url).catch(() => {});
  if (target.kind === 'anchor') return reading.heading(target.id)?.scrollIntoView();
  if (target.kind === 'none' || !active?.path) return;
  const path =
    target.kind === 'wiki'
      ? await call<string | null>('resolve_wiki', { document: active.path, name: target.name })
      : await call<string | null>('resolve_link', { document: active.path, href: target.href });
  // A link to a file that is not there does nothing.
  if (!path) return;
  try {
    await openFiles({ files: [await call<DocumentFile>('read_document', { path })], errors: [], bench: null });
  } catch (err) {
    tellUser(String(err));
  }
}

/** Local images are read through Rust, which serves image files only; the page has no other way to the disk. */
async function loadImages(root: HTMLElement, _rendered: unknown, current: () => boolean): Promise<void> {
  const document_ = active?.path;
  if (!document_) return;
  const local = [...root.querySelectorAll('img')].filter((img) => {
    const src = img.getAttribute('src') ?? '';
    return src !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('//');
  });
  await Promise.all(
    local.map(async (img) => {
      const src = img.getAttribute('src') as string;
      img.removeAttribute('src');
      try {
        const data = await call<string>('read_image', { document: document_, src });
        if (current()) img.src = data;
      } catch {
        // The image stays broken, with its alt text.
      }
    }),
  );
}

function onMenu(id: string) {
  const tab = active;
  if (id === 'new-tab') return void activate(newTab(null));
  if (id === 'next-tab') return step(1);
  if (id === 'previous-tab') return step(-1);
  if (id === 'text-bigger') return changeTextScale(textScale + 0.1);
  if (id === 'text-smaller') return changeTextScale(textScale - 0.1);
  if (id === 'text-reset') return changeTextScale(1);
  if (!tab) return;
  if (id === 'save') void save(tab);
  else if (id === 'save-as') void save(tab, true);
  else if (id === 'close-tab') void closeTab(tab);
  // Each view's shortcut toggles it: pressing it again goes back to the other view.
  else if (id === 'view-reading') void setMode(tab.mode === 'reading' ? 'raw' : 'reading');
  else if (id === 'view-raw') void setMode(tab.mode === 'raw' ? 'reading' : 'raw');
}

editorEvents.onUpdate = (update) => {
  if (!active || update.view !== editor) return;
  const wasDirty = isDirty(active);
  active.state = update.state;
  if (update.docChanged && wasDirty !== isDirty(active)) renderTabs();
};

window.addEventListener('keydown', (event) => {
  // ⌃1 to ⌃9 go to that tab.
  if (event.ctrlKey && !event.metaKey && !event.altKey && /^[1-9]$/.test(event.key)) {
    const tab = tabs[Number(event.key) - 1];
    if (tab) {
      event.preventDefault();
      void activate(tab);
    }
  }
});

/** In benchmark mode, reports the open that just happened or runs the requested scenario. Otherwise does nothing. */
async function measure(payload: OpenPayload, via: Via, began: number, shown: Promise<void>) {
  if (!payload.bench) return;
  const { scenario, steps } = payload.bench;
  const text = payload.files.at(-1)?.text ?? '';
  if (scenario === 'open') {
    // "Readable" is the text on screen in the right font; math and diagrams may still be filling in.
    while (readingHost.hidden && active?.mode === 'reading') await new Promise((done) => setTimeout(done, 1));
    return reportOpen(via, began, epochNow(), text);
  }
  await shown;
  if (scenario === 'probe') return runProbe(steps, probeStep);
  // The editing scenarios measure the editor, so it has to be the view on screen.
  await setMode('raw');
  if (scenario === 'switch') void runSwitch(editor, text);
  else void runTyping(editor);
}

/** What a probe can ask the app to do before it reports what is on screen. */
async function probeStep(name: string): Promise<void> {
  const [verb, arg = ''] = name.split(':');
  if (verb === 'raw' || verb === 'reading') await setMode(verb);
  else if (verb === 'theme') theme.set(arg as ThemeSetting);
  else if (verb === 'scale') setTextScale(Number(arg));
  else if (verb === 'tab') await activate(tabs[Number(arg) - 1] ?? null);
  else if (verb === 'type') editor.dispatch(editor.state.replaceSelection(arg));
  else if (verb === 'save' && active) await save(active);
  else if (verb === 'menu') onMenu(arg);
  else if (verb === 'bottom') {
    const el = readingHost.hidden ? editor.scrollDOM : readingHost;
    el.scrollTop = el.scrollHeight;
  } else if (verb === 'scroll') {
    const el = readingHost.hidden ? editor.scrollDOM : readingHost;
    el.scrollTop = Number(arg);
  } else throw new Error(`unknown step ${name}`);
  await new Promise((done) => setTimeout(done, 400));
}

function receive(payload: OpenPayload, via: Via, began: number) {
  const shown = openFiles(payload);
  void measure(payload, via, began, shown);
}

setTextScale(boot.settings.textScale);
// The first files arrive with the page itself, so they are on screen without a round trip to Rust.
receive(boot, 'boot', start);

if (inTauri) {
  await listen<unknown>('open-files', (event) => receive(readPayload(event.payload), 'event', epochNow()));
  await listen<{ id: string }>('menu', (event) => onMenu(event.payload.id));
  await listen<ThemeSetting>('theme', (event) => theme.set(event.payload));
  await listen<{ quit: boolean }>('close-requested', (event) => void closeWindow(event.payload.quit));
  await listen<{ path: string }>('file-changed', (event) => {
    const tab = tabs.find((other) => other.path === event.payload.path);
    if (tab) void reload(tab, false);
  });
  await listen<string>('macros', (event) => {
    setMacros(event.payload);
    void showReading(false);
  });
  // Files that arrived while the page was still loading were held back until these listeners existed.
  for (const payload of await invoke<unknown[]>('frontend_ready')) receive(readPayload(payload), 'queue', epochNow());
}
