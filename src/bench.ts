// Benchmark reporting. Nothing here runs unless the app was started in benchmark mode.
import { invoke } from '@tauri-apps/api/core';
import type { EditorView } from '@codemirror/view';
import { showDocument } from './editor';
import { afterNextPaint, epochNow } from './paint';

export type Via = 'boot' | 'queue' | 'event';

const PROSE_FONT = '17.5px "Source Serif 4"';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const report = (body: Record<string, unknown>) => invoke('bench_report', { report: body });

/** The moment the engine itself reports first painting content, if it does. */
function firstContentfulPaint(): number | null {
  const entry = performance.getEntriesByName('first-contentful-paint')[0];
  return entry ? performance.timeOrigin + entry.startTime : null;
}

/**
 * Reports one open. "Painted" means the editor holds the text, the reading font has loaded, and the frame that
 * shows both has been painted.
 */
export async function reportOpen(via: Via, start: number, mounted: number, text: string): Promise<void> {
  await document.fonts.load(PROSE_FONT);
  const fontsReady = epochNow();
  const painted = await afterNextPaint();
  const content = document.querySelector('.cm-content');
  const scroller = document.querySelector('.cm-scroller');
  await report({
    // Evidence that the editor's own stylesheet applied: without it the scroller is a plain block that lays out
    // the whole document and cannot scroll.
    layout: scroller
      ? {
          scroller: getComputedStyle(scroller).display,
          scrollable: scroller.scrollHeight > scroller.clientHeight,
          lines: document.querySelectorAll('.cm-line').length,
        }
      : null,
    scenario: 'open',
    via,
    navStart: performance.timeOrigin,
    start,
    mounted,
    fontsReady,
    fcp: firstContentfulPaint(),
    painted,
    docBytes: new TextEncoder().encode(text).length,
    // Evidence that what was painted is the real thing: the font, the colours and the document.
    fontLoaded: document.fonts.check(PROSE_FONT),
    font: content ? getComputedStyle(content).fontFamily : null,
    background: getComputedStyle(document.body).backgroundColor,
    theme: document.documentElement.dataset.theme ?? null,
    title: document.title,
    visibility: document.visibilityState,
  });
}

/** Stand-in for switching tabs: swaps the editor between two documents of the same size and times each swap. */
export async function runSwitch(view: EditorView, text: string): Promise<void> {
  const lines = text.split('\n');
  const half = Math.floor(lines.length / 2);
  const other = [...lines.slice(half), ...lines.slice(0, half)].join('\n');
  await document.fonts.load(PROSE_FONT);
  await afterNextPaint();
  await sleep(500);
  const samples: number[] = [];
  for (let i = 0; i < 20; i++) {
    const began = performance.now();
    showDocument(view, i % 2 === 0 ? other : text);
    await afterNextPaint();
    samples.push(performance.now() - began);
    await sleep(50);
  }
  await report({ scenario: 'switch', samples, visibility: document.visibilityState });
}

/** Types into the middle of the document and times each keystroke until its frame is painted. */
export async function runTyping(view: EditorView): Promise<void> {
  await document.fonts.load(PROSE_FONT);
  await afterNextPaint();
  view.dispatch({ selection: { anchor: Math.floor(view.state.doc.length / 2) }, scrollIntoView: true });
  view.focus();
  await sleep(500);
  const samples: number[] = [];
  let method = 'execCommand';
  for (let i = 0; i < 200; i++) {
    const began = performance.now();
    // Goes through the browser's own editing path, as a real keystroke does.
    if (method === 'dispatch' || !document.execCommand('insertText', false, 'x')) {
      method = 'dispatch';
      view.dispatch(view.state.replaceSelection('x'));
    }
    await afterNextPaint();
    samples.push(performance.now() - began);
    await sleep(30);
  }
  await report({
    scenario: 'typing',
    method,
    samples,
    docBytes: new TextEncoder().encode(view.state.doc.toString()).length,
    visibility: document.visibilityState,
  });
}
