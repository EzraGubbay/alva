import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { reportFailure, reportOpen, runProbe, runSwitch, runTyping, type Via } from './bench';
import { noticeText, type OpenPayload, readBoot, titleFor } from './boot';
import { createEditor, showDocument } from './editor';
import type { LinkTarget } from './links';
import { epochNow } from './paint';
import { renderer } from './render/client';
import { createReadingView } from './views/reading';

declare global {
  interface Window {
    __ALVA_BOOT__?: unknown;
  }
}

const start = epochNow();
const editorHost = document.getElementById('editor') as HTMLElement;
const readingHost = document.getElementById('reading') as HTMLElement;
const notice = document.getElementById('notice') as HTMLElement;

function follow(target: LinkTarget) {
  if (target.kind === 'external') void openUrl(target.url);
  else if (target.kind === 'anchor') reading.heading(target.id)?.scrollIntoView();
}

// The first file arrives with the page itself, so it is on screen without a round trip to Rust.
const boot = readBoot(window);
const editor = createEditor(editorHost, boot.file?.text ?? '');
const reading = createReadingView(readingHost, follow);

/** In benchmark mode, reports the open that just happened or runs the requested scenario. Otherwise does nothing. */
function measure(payload: OpenPayload, via: Via, began: number, settled: Promise<void>) {
  if (!payload.bench) return;
  const mounted = epochNow();
  const text = payload.file?.text ?? '';
  const { scenario, steps } = payload.bench;
  if (scenario === 'open') return void reportOpen(via, began, mounted, text);
  if (scenario === 'probe') return void settled.then(() => runProbe(steps, async () => {}));
  // The editing scenarios measure the editor, so it has to be the view on screen.
  readingHost.hidden = true;
  editorHost.hidden = false;
  editor.requestMeasure();
  if (scenario === 'switch') void runSwitch(editor, text);
  else void runTyping(editor);
}

/** Puts a file on screen: rendered, in the Reading view. */
async function show(payload: OpenPayload, via: Via, began: number) {
  notice.textContent = noticeText(payload);
  document.title = titleFor(payload);
  const text = payload.file?.text ?? '';
  let settled = Promise.resolve();
  try {
    // What is on screen stays there until the new document is ready.
    const rendered = await renderer.render(text);
    if (rendered) settled = reading.show(rendered, { resetScroll: true });
  } catch (err) {
    notice.textContent = `Could not render this document: ${err instanceof Error ? err.message : String(err)}`;
    if (payload.bench) void reportFailure(notice.textContent);
  }
  measure(payload, via, began, settled);
}

void show(boot, 'boot', start);

if ('__TAURI_INTERNALS__' in window) {
  const later = (payload: OpenPayload, via: Via) => {
    const began = epochNow();
    showDocument(editor, payload.file?.text ?? '');
    void show(payload, via, began);
  };
  await listen<OpenPayload>('open-file', (event) => later(event.payload, 'event'));
  // Files that arrived while the page was still loading were held back until this listener existed.
  for (const payload of await invoke<OpenPayload[]>('frontend_ready')) later(payload, 'queue');
}
