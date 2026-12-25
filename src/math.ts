// Math typesetting with MathJax 3, configured as in Quire and loaded from the app itself the first time a
// document needs it.
import { macroDefinitions } from './macros';

interface MathJaxApi {
  typesetPromise(elements: HTMLElement[]): Promise<void>;
  typesetClear(): void;
  texReset(): void;
  tex2chtmlPromise(tex: string, options?: { display?: boolean }): Promise<HTMLElement>;
  startup: { promise: Promise<void>; defaultReady(): void; document: { clear(): void; updateDocument(): void } };
}

declare global {
  interface Window {
    MathJax?: unknown;
  }
}

let loading: Promise<MathJaxApi> | null = null;
let macroBlock = '';
let macrosApplied = true;

function load(): Promise<MathJaxApi> {
  loading ??= new Promise<MathJaxApi>((resolve, reject) => {
    window.MathJax = {
      loader: { load: ['[tex]/ams', 'ui/safe'] },
      options: { safeOptions: { safeProtocols: { mailto: true, file: false } } },
      tex: {
        packages: { '[+]': ['ams'] },
        inlineMath: [['$', '$'], ['\\(', '\\)']],
        displayMath: [['$$', '$$'], ['\\[', '\\]']],
      },
      startup: {
        // The app decides when and what to typeset.
        typeset: false,
        ready() {
          const api = window.MathJax as MathJaxApi;
          api.startup.defaultReady();
          api.startup.promise.then(() => resolve(api), reject);
        },
      },
    };
    const script = document.createElement('script');
    script.src = '/mathjax/tex-mml-chtml.js';
    script.async = true;
    script.onerror = () => reject(new Error('MathJax could not be loaded'));
    document.head.append(script);
  });
  return loading;
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Runs MathJax work one piece at a time. A piece can stop halfway to load an extension (`\cancel`), and another one
 * running meanwhile would find that command undefined.
 */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work);
  last = mine.catch(() => {});
  return mine;
}

/** Sets the user's macros. They take effect the next time a document is typeset. */
export function setMacros(tex: string): void {
  macroBlock = macroDefinitions(tex).block;
  macrosApplied = false;
}

/**
 * Typesets the math under `root`. A TeX error is shown where it is and the rest is typeset as usual. `current`
 * turns false when the content has been replaced since, and the work is dropped.
 */
export const typeset = (root: HTMLElement, current: () => boolean): Promise<void> => inTurn(() => typesetNow(root, current));

async function typesetNow(root: HTMLElement, current: () => boolean): Promise<void> {
  const mathjax = await load();
  if (!current()) return;
  if (!macrosApplied) {
    macrosApplied = true;
    // Definitions made in one formula stay for all later ones.
    if (macroBlock) await mathjax.tex2chtmlPromise(macroBlock).catch(() => {});
  }
  if (!current()) return;
  mathjax.typesetClear();
  // Otherwise a `\label` that was already typeset once is reported as a duplicate.
  mathjax.texReset();
  await mathjax.typesetPromise([root]);
}

/** Typesets one formula on its own, for a preview. */
export const typesetFormula = (tex: string, display: boolean): Promise<HTMLElement> => inTurn(() => formulaNow(tex, display));

async function formulaNow(tex: string, display: boolean): Promise<HTMLElement> {
  const mathjax = await load();
  if (!macrosApplied) {
    macrosApplied = true;
    if (macroBlock) await mathjax.tex2chtmlPromise(macroBlock).catch(() => {});
  }
  mathjax.texReset();
  const node = await mathjax.tex2chtmlPromise(tex, { display });
  // A formula made on its own brings no styles with it: the page's MathJax stylesheet is brought up to date.
  mathjax.startup.document.clear();
  mathjax.startup.document.updateDocument();
  return node;
}
