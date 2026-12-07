/** A Markdown file as Rust read it. */
export interface OpenedFile {
  path: string;
  text: string;
}

export type BenchScenario = 'open' | 'switch' | 'typing' | 'probe';

/**
 * What Rust hands the page for each file it opens: injected as `window.__ALVA_BOOT__` before the page's own scripts
 * run, or sent later as an `open-file` event. `bench` is set only when the app was started in benchmark mode.
 */
export interface OpenPayload {
  file: OpenedFile | null;
  error: string | null;
  bench: { scenario: BenchScenario; steps?: string | null } | null;
}

const EMPTY: OpenPayload = { file: null, error: null, bench: null };
const SCENARIOS: readonly string[] = ['open', 'switch', 'typing', 'probe'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPayload(value: unknown): value is OpenPayload {
  if (!isRecord(value)) return false;
  const { file, error, bench } = value;
  const fileOk = file === null || (isRecord(file) && typeof file.path === 'string' && typeof file.text === 'string');
  const errorOk = error === null || typeof error === 'string';
  const benchOk = bench === null || (isRecord(bench) && SCENARIOS.includes(bench.scenario as string));
  return fileOk && errorOk && benchOk;
}

/** Reads the payload Rust injected. A missing or malformed value gives an empty window rather than an exception. */
export function readBoot(win: { __ALVA_BOOT__?: unknown }): OpenPayload {
  return isPayload(win.__ALVA_BOOT__) ? win.__ALVA_BOOT__ : { ...EMPTY };
}

/** The message to show when a file could not be read. */
export function noticeText(payload: OpenPayload): string {
  return payload.error ?? '';
}

/** The window title: the file's name, or the app's. */
export function titleFor(payload: OpenPayload): string {
  const name = payload.file?.path.split('/').pop();
  return name || 'Alva';
}
