import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { noticeText, type OpenPayload, readBoot, titleFor } from './boot';
import { createEditor, showDocument } from './editor';

declare global {
  interface Window {
    __ALVA_BOOT__?: unknown;
  }
}

const host = document.getElementById('editor') as HTMLElement;
const notice = document.getElementById('notice') as HTMLElement;

function describe(payload: OpenPayload) {
  notice.textContent = noticeText(payload);
  document.title = titleFor(payload);
}

// The first file arrives with the page itself, so it is on screen without a round trip to Rust.
const boot = readBoot(window);
const view = createEditor(host, boot.file?.text ?? '');
describe(boot);

/** Shows a file that arrived after the page loaded. */
function show(payload: OpenPayload) {
  showDocument(view, payload.file?.text ?? '');
  describe(payload);
}

if ('__TAURI_INTERNALS__' in window) {
  await listen<OpenPayload>('open-file', (event) => show(event.payload));
  // Files that arrived while the page was still loading were held back until this listener existed.
  for (const payload of await invoke<OpenPayload[]>('frontend_ready')) show(payload);
}
