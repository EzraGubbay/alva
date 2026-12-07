import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { reportOpen, runSwitch, runTyping, type Via } from './bench';
import { noticeText, type OpenPayload, readBoot, titleFor } from './boot';
import { createEditor, showDocument } from './editor';
import { epochNow } from './paint';

declare global {
  interface Window {
    __ALVA_BOOT__?: unknown;
  }
}

const start = epochNow();
const host = document.getElementById('editor') as HTMLElement;
const notice = document.getElementById('notice') as HTMLElement;

function describe(payload: OpenPayload) {
  notice.textContent = noticeText(payload);
  document.title = titleFor(payload);
}

/** In benchmark mode, reports the open that just happened or runs the requested scenario. Otherwise does nothing. */
function measure(payload: OpenPayload, via: Via, began: number) {
  if (!payload.bench) return;
  const mounted = epochNow();
  const text = payload.file?.text ?? '';
  if (payload.bench.scenario === 'open') void reportOpen(via, began, mounted, text);
  else if (payload.bench.scenario === 'switch') void runSwitch(view, text);
  else void runTyping(view);
}

// The first file arrives with the page itself, so it is on screen without a round trip to Rust.
const boot = readBoot(window);
const view = createEditor(host, boot.file?.text ?? '');
describe(boot);
measure(boot, 'boot', start);

/** Shows a file that arrived after the page loaded. */
function show(payload: OpenPayload, via: Via) {
  const began = epochNow();
  showDocument(view, payload.file?.text ?? '');
  describe(payload);
  measure(payload, via, began);
}

if ('__TAURI_INTERNALS__' in window) {
  await listen<OpenPayload>('open-file', (event) => show(event.payload, 'event'));
  // Files that arrived while the page was still loading were held back until this listener existed.
  for (const payload of await invoke<OpenPayload[]>('frontend_ready')) show(payload, 'queue');
}
