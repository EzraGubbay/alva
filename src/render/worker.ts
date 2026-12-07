// Runs the Markdown pipeline off the main thread, so a large document never blocks typing or scrolling.
import type { RenderRequest, RenderResult } from './client';
import { renderDocument } from './document';

const scope = self as unknown as {
  postMessage(msg: RenderResult): void;
  addEventListener(type: 'message', cb: (event: MessageEvent<RenderRequest>) => void): void;
};

scope.addEventListener('message', async ({ data }) => {
  try {
    scope.postMessage({ id: data.id, rendered: await renderDocument(data.md) });
  } catch (err) {
    scope.postMessage({ id: data.id, error: err instanceof Error ? err.message : String(err) });
  }
});
