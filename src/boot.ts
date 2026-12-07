import type { ThemeSetting } from './theme';

/** A file as Rust read it. `text` keeps the file's own line endings; a byte-order mark is taken off and noted. */
export interface DocumentFile {
  path: string;
  text: string;
  bom: boolean;
  /** Not valid UTF-8: shown with replacement characters, and never saved over. */
  readOnly: boolean;
  modified: number;
}

export type BenchScenario = 'open' | 'switch' | 'typing' | 'probe';

/**
 * What Rust hands the page for each open: injected as `window.__ALVA_BOOT__` before the page's own scripts run, or
 * sent later as an `open-files` event. `bench` is set only when the app was started in benchmark mode.
 */
export interface OpenPayload {
  files: DocumentFile[];
  errors: string[];
  bench: { scenario: BenchScenario; steps?: string | null } | null;
  /** The file to show when several arrive at once. Without it, the last one is shown. */
  active?: string | null;
}

export interface Settings {
  theme: ThemeSetting;
  textScale: number;
}

/** What a new window starts with. */
export interface Boot extends OpenPayload {
  settings: Settings;
  /** The text of the user's macros file, or null when there is none to read. */
  macros: string | null;
  macrosPath: string | null;
}

const SCENARIOS: readonly string[] = ['open', 'switch', 'typing', 'probe'];
const THEMES: readonly string[] = ['system', 'light', 'dark'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFile(value: unknown): value is DocumentFile {
  return isRecord(value) && typeof value.path === 'string' && typeof value.text === 'string';
}

/** Reads a payload from Rust. Anything missing or malformed is left out rather than thrown. */
export function readPayload(value: unknown): OpenPayload {
  if (!isRecord(value)) return { files: [], errors: [], bench: null };
  const files = Array.isArray(value.files) ? value.files.filter(isFile) : [];
  const errors = Array.isArray(value.errors) ? value.errors.filter((e): e is string => typeof e === 'string') : [];
  const bench = isRecord(value.bench) && SCENARIOS.includes(value.bench.scenario as string) ? value.bench : null;
  return {
    files: files.map((file) => ({ ...file, bom: file.bom === true, readOnly: file.readOnly === true, modified: Number(file.modified) || 0 })),
    errors,
    bench: bench as OpenPayload['bench'],
    active: typeof value.active === 'string' ? value.active : null,
  };
}

/** Reads what Rust injected for a new window. A missing or malformed value gives an empty window. */
export function readBoot(win: { __ALVA_BOOT__?: unknown }): Boot {
  const raw = isRecord(win.__ALVA_BOOT__) ? win.__ALVA_BOOT__ : {};
  const settings = isRecord(raw.settings) ? raw.settings : {};
  const scale = Number(settings.textScale);
  return {
    ...readPayload(raw),
    settings: {
      theme: THEMES.includes(settings.theme as string) ? (settings.theme as ThemeSetting) : 'system',
      textScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    },
    macros: typeof raw.macros === 'string' ? raw.macros : null,
    macrosPath: typeof raw.macrosPath === 'string' ? raw.macrosPath : null,
  };
}

/** A file's name, for its tab and the window title. */
export function nameOf(path: string | null): string {
  return path?.split('/').pop() || 'Untitled';
}
