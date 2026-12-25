import type { Rendered } from './document';

export type RenderRequest = { id: number; md: string };
export type RenderResult = { id: number; rendered: Rendered } | { id: number; error: string };

export interface RenderPort {
  post(msg: RenderRequest): void;
  onResult(cb: (msg: RenderResult) => void): void;
  /** Called when the worker itself fails (it could not load, or it crashed). */
  onFailure?(cb: (reason: string) => void): void;
}

export interface Renderer {
  /**
   * Renders a document off the main thread. Resolves with null when a newer screen request has been made since:
   * the caller keeps what is on screen. With `keep`, always resolves with the rendered document. Text that was
   * rendered recently resolves at once.
   */
  render(md: string): Promise<Rendered | null>;
  render(md: string, options: { keep: true }): Promise<Rendered>;
}

export function createRenderer(openPort: () => RenderPort, remembered = 8): Renderer {
  let port: RenderPort | null = null;
  let nextId = 0;
  let lastScreenId = 0;
  const waiting = new Map<
    number,
    { md: string; keep: boolean; resolve: (r: Rendered | null) => void; reject: (e: Error) => void }
  >();
  // Insertion order is age: the first key is the oldest.
  const cache = new Map<string, Rendered>();

  function remember(md: string, rendered: Rendered) {
    cache.delete(md);
    cache.set(md, rendered);
    while (cache.size > remembered) cache.delete(cache.keys().next().value as string);
  }

  function settle(msg: RenderResult) {
    const request = waiting.get(msg.id);
    if (!request) return;
    waiting.delete(msg.id);
    if ('error' in msg) return request.reject(new Error(msg.error));
    remember(request.md, msg.rendered);
    request.resolve(request.keep || msg.id === lastScreenId ? msg.rendered : null);
  }

  function render(md: string): Promise<Rendered | null>;
  function render(md: string, options: { keep: true }): Promise<Rendered>;
  function render(md: string, options?: { keep?: boolean }): Promise<Rendered | null> {
    const keep = options?.keep === true;
    const id = ++nextId;
    if (!keep) lastScreenId = id;
    const known = cache.get(md);
    if (known) {
      remember(md, known);
      return Promise.resolve(known);
    }
    if (!port) {
      port = openPort();
      port.onResult(settle);
      port.onFailure?.((reason) => {
        for (const [id, request] of waiting) {
          waiting.delete(id);
          request.reject(new Error(reason));
        }
        port = null;
      });
    }
    return new Promise((resolve, reject) => {
      waiting.set(id, { md, keep, resolve, reject });
      port?.post({ id, md });
    });
  }

  return { render };
}

/** The app's renderer. The worker starts on the first document that needs rendering. */
export const renderer: Renderer = createRenderer(() => {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return {
    post: (msg) => worker.postMessage(msg),
    onResult: (cb) => worker.addEventListener('message', (event: MessageEvent<RenderResult>) => cb(event.data)),
    onFailure: (cb) => worker.addEventListener('error', (event) => cb(event.message || 'the renderer could not start')),
  };
});
