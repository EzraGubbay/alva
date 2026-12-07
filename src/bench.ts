// Benchmark and probe reporting. Nothing here runs unless the app was started in benchmark mode.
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

/** The element holding the text of whichever view is showing. */
function visibleContent(): { view: 'reading' | 'raw' | 'edit'; scroller: Element; content: Element } | null {
  const reading = document.getElementById('reading');
  const body = reading?.querySelector('.reading-body');
  if (reading && body && !reading.hidden) return { view: 'reading', scroller: reading, content: body };
  const scroller = document.querySelector('.cm-scroller');
  const content = document.querySelector('.cm-content');
  const view = document.querySelector('.cm-editor.alva-edit') ? 'edit' : 'raw';
  return scroller && content ? { view, scroller, content } : null;
}

/**
 * Evidence that the view's stylesheet applied and the document scrolls: without its styles a view lays the whole
 * document out and cannot scroll.
 */
function layout() {
  const visible = visibleContent();
  if (!visible) return null;
  const { view, scroller, content } = visible;
  const styled =
    view === 'reading'
      ? getComputedStyle(content).maxWidth !== 'none'
      : getComputedStyle(scroller).display === 'flex';
  return { view, styled, scrollable: scroller.scrollHeight > scroller.clientHeight, blocks: content.childElementCount };
}

/**
 * Reports one open. "Painted" means the view holds the text, the reading font has loaded, and the frame that
 * shows both has been painted.
 */
export async function reportOpen(via: Via, start: number, mounted: number, text: string): Promise<void> {
  await document.fonts.load(PROSE_FONT);
  const fontsReady = epochNow();
  const painted = await afterNextPaint();
  const content = visibleContent()?.content;
  await report({
    scenario: 'open',
    via,
    navStart: performance.timeOrigin,
    start,
    mounted,
    fontsReady,
    fcp: firstContentfulPaint(),
    painted,
    docBytes: new TextEncoder().encode(text).length,
    // Evidence that what was painted is the real thing: the layout, the font, the colours and the document.
    layout: layout(),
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

/** Reports a failure, so a script waiting for a report sees why none came. */
export const reportFailure = (message: string) => report({ scenario: 'error', message });

const count = (root: ParentNode, selector: string) => root.querySelectorAll(selector).length;
const style = (el: Element | null | undefined) => (el ? getComputedStyle(el) : null);

/** What is on screen right now, as facts a script can check. It stands in for a screenshot. */
function describeScreen(label: string): Record<string, unknown> {
  try {
    return screenFacts(label);
  } catch (err) {
    return { scenario: 'probe', label, error: err instanceof Error ? `${err.message}\n${err.stack}` : String(err) };
  }
}

function screenFacts(label: string): Record<string, unknown> {
  const visible = visibleContent();
  const root = visible?.content ?? document.body;
  const first = (selector: string) => root.querySelector(selector);
  const gutter = style(document.querySelector('.cm-gutters'));
  const css = (selector: string, ...props: string[]) => {
    const computed = style(selector === ':scope' ? root as Element : first(selector));
    return computed ? Object.fromEntries(props.map((prop) => [prop, computed.getPropertyValue(prop)])) : null;
  };
  return {
    scenario: 'probe',
    label,
    view: visible?.view ?? null,
    theme: document.documentElement.dataset.theme ?? null,
    title: document.title,
    layout: layout(),
    counts: {
      h1: count(root, 'h1'),
      h2: count(root, 'h2'),
      p: count(root, 'p'),
      links: count(root, 'a[href]'),
      wikilinks: count(root, 'a.wikilink'),
      images: count(root, 'img'),
      tables: count(root, 'table'),
      codeBlocks: count(root, 'pre > code'),
      highlighted: count(root, 'pre .hljs-keyword, pre .hljs-string, pre .hljs-title, pre .hljs-number'),
      callouts: count(root, '.callout'),
      algorithms: count(root, '.algorithm'),
      marks: count(root, 'mark'),
      termLabels: count(root, 'strong.term-label'),
      checkboxes: count(root, 'input[type="checkbox"]'),
      enabledCheckboxes: count(root, 'input[type="checkbox"]:not(:disabled)'),
      frontMatter: count(root, '.front-matter'),
      math: count(root, '.math'),
      mjx: count(root, 'mjx-container'),
      mjxErrors: count(root, 'mjx-merror, [data-mjx-error]'),
      mermaid: count(root, 'pre.mermaid'),
      mermaidSvg: count(root, 'pre.mermaid svg'),
      mermaidErrors: count(root, 'pre.mermaid[data-rendered="error"]'),
      scripts: count(document, 'script:not([src^="/assets/"]):not([type="module"])'),
      handlers: count(root, '[onclick], [onerror], [onload]'),
      lineNumbers: count(document, '.cm-lineNumbers .cm-gutterElement'),
      editHeadings: count(root, '.cm-h'),
      editMarks: count(root, '.cm-mark'),
      editMath: count(root, '.cm-math mjx-container'),
      editBullets: count(root, '.cm-bullet'),
      mathPanels: count(document, '.cm-math-panel mjx-container'),
    },
    css: {
      body: style(document.body)?.backgroundColor ?? null,
      content: css(':scope', 'font-family', 'font-size', 'line-height', 'color', 'max-width'),
      h1: css('h1', 'font-size', 'font-weight'),
      link: css('a[href]', 'color'),
      inlineCode: css('p code', 'font-family', 'font-size', 'background-color'),
      pre: css('pre', 'font-size', 'background-color', 'border-radius'),
      mark: css('mark', 'background-color'),
      callout: css('.callout', 'background-color', 'border-left-color'),
      gutter: gutter ? { color: gutter.color, background: gutter.backgroundColor } : null,
    },
    dirs: [...root.children].slice(0, 12).map((el) => `${el.tagName.toLowerCase()}:${style(el)?.direction}`),
    textSample: (root.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
    resources: [...new Set(performance.getEntriesByType('resource').map((entry) => new URL(entry.name).origin))],
    scrollTop: visible?.scroller.scrollTop ?? null,
  };
}

/**
 * Probe mode: reports what is on screen once the document has settled, then again after each step. A step is a
 * name the app knows how to act on (`raw`, `reading`, `theme:dark`, ...).
 */
export async function runProbe(steps: string | null | undefined, act: (step: string) => Promise<void>): Promise<void> {
  await document.fonts.ready;
  await afterNextPaint();
  await report(describeScreen('open'));
  for (const step of (steps ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    try {
      await act(step);
    } catch (err) {
      await report({ scenario: 'probe', label: step, error: err instanceof Error ? err.message : String(err) });
      continue;
    }
    await afterNextPaint();
    await report(describeScreen(step));
  }
}
