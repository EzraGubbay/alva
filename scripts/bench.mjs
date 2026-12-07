// Measures Alva's speed limits against a release build.
//
//   pnpm bench [cold|warm|warm-nowindow|switch|typing|size|all]... [--runs 20] [--app <Alva.app>]
//
// Time zero is taken just before `open` is spawned; the app reports the moment the text has been painted. The app
// only paints while its window is visible, so run this with the display awake and leave the Mac alone meanwhile.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { reportProblem } from './lib/check.mjs';
import { countLines, waitForLine } from './lib/log.mjs';
import { retry } from './lib/retry.mjs';
import { median, p95, verdict } from './lib/stats.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const FIXTURES = resolve(ROOT, 'bench/fixtures');
const A = resolve(FIXTURES, 'a-50k.md');
const B = resolve(FIXTURES, 'b-50k.md');
const BIG = resolve(FIXTURES, 'c-1m.md');
const PROCESS = 'alva';

const LIMITS = {
  cold: { label: 'Open a file, app not running', unit: 'ms', target: 400, limit: 700 },
  warm: { label: 'Open a file, app running with a window', unit: 'ms', target: 100, limit: 150 },
  // A new web view has to be created here, so this case has its own, looser limits.
  'warm-nowindow': { label: 'Open a file, app running without a window', unit: 'ms', target: 220, limit: 300 },
  switch: { label: 'Switch document (stand-in for a tab switch)', unit: 'ms', target: 30, limit: 50 },
  typing: { label: 'Keystroke to screen, 1 MB file', unit: 'ms', target: 16, limit: 33, p95Target: true },
  size: { label: 'App bundle size', unit: 'MB', target: 15, limit: 25 },
};

// A cold open normally arrives with the page itself; if the file event loses the race with the first window, it
// is queued and delivered as soon as the page listens. Both are real cold opens.
const COLD = ['boot', 'queue'];
const WARM = ['event'];

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const now = () => performance.timeOrigin + performance.now();
const round = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : x);

function parseArgs(argv) {
  const options = { runs: 20, app: resolve(ROOT, 'src-tauri/target/release/bundle/macos/Alva.app'), scenarios: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--runs') options.runs = Number(argv[++i]);
    else if (argv[i] === '--app') options.app = resolve(argv[++i]);
    else if (argv[i] === 'all') options.scenarios.push(...Object.keys(LIMITS));
    else if (argv[i] in LIMITS) options.scenarios.push(argv[i]);
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (options.scenarios.length === 0) options.scenarios.push(...Object.keys(LIMITS));
  if (!Number.isInteger(options.runs) || options.runs < 1) throw new Error('--runs needs a positive whole number');
  return options;
}

function isRunning() {
  try {
    execFileSync('pgrep', ['-x', PROCESS], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function quit() {
  const deadline = Date.now() + 10_000;
  for (const signal of ['-TERM', '-KILL']) {
    try {
      execFileSync('pkill', [signal, '-x', PROCESS], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
    while (isRunning() && Date.now() < deadline) await sleep(50);
    if (!isRunning()) return;
  }
  throw new Error('the app did not quit');
}

function makeSession(app) {
  const log = join(mkdtempSync(join(tmpdir(), 'alva-bench-')), 'log.jsonl');

  /** Opens `file` in the app as Finder would, and returns the app's next report. */
  async function request(file, env, timeoutMs) {
    const args = ['-a', app, file, '--env', `ALVA_BENCH_LOG=${log}`];
    for (const [name, value] of Object.entries(env)) args.push('--env', `${name}=${value}`);
    const before = countLines(log);
    const t0 = now();
    spawn('open', args, { stdio: 'ignore' });
    const line = await waitForLine(log, before, timeoutMs);
    return { t0, ...line };
  }

  /**
   * Opens `file` and returns the report written once its text is painted. Throws unless the report is the answer
   * to this request: the right document, by one of the routes in `via`, painted visibly with its styles.
   */
  async function open(file, via, env = {}, timeoutMs = 10_000) {
    const report = await request(file, env, timeoutMs);
    const expected = { title: basename(file), docBytes: statSync(file).size, via, t0: report.t0 };
    const problem = reportProblem(report, expected);
    if (problem) throw new Error(problem);
    return report;
  }

  /**
   * Starts the app afresh with `file`. Something outside the app can keep a launch from ever painting (a system
   * lock screen or app blocker put over the window, a covered display), so a setup launch gets three tries.
   */
  function launch(file, env = {}, timeoutMs = 10_000) {
    return retry(3, async () => {
      await quit();
      await sleep(1500);
      return env.ALVA_BENCH_SCENARIO ? request(file, env, timeoutMs) : open(file, COLD, env, timeoutMs);
    });
  }

  return { open, launch };
}

/** Runs `step` `runs` times; a run that throws (no paint report) is counted as lost instead of stopping the series. */
async function series(runs, step) {
  const samples = [];
  const reports = [];
  const lost = [];
  for (let i = 0; i < runs; i++) {
    try {
      const report = await step(i);
      samples.push(report.js.painted - report.t0);
      reports.push(report);
    } catch (err) {
      lost.push(err.message);
    }
  }
  return { samples, reports, lost };
}

const STAGES = [
  ['open to process start', (r) => r.rust.tMain - r.t0],
  ['process start to file event', (r) => r.rust.tOpened - r.rust.tMain],
  ['file event to window created', (r) => r.rust.tWindowBuilt - r.rust.tOpened],
  ['window created to page load start', (r) => r.js.navStart - r.rust.tWindowBuilt],
  ['page load start to script start', (r) => r.js.start - r.js.navStart],
  ['script start to editor mounted', (r) => r.js.mounted - r.js.start],
  ['editor mounted to painted', (r) => r.js.painted - r.js.mounted],
];

function stages(reports) {
  const boot = reports.filter((r) => r.js.via === 'boot' && r.rust.tWindowBuilt);
  return STAGES.map(([name, of]) => ({ name, median: round(median(boot.map(of))) }));
}

function countBy(reports, key) {
  const counts = {};
  for (const r of reports) counts[r.js[key]] = (counts[r.js[key]] ?? 0) + 1;
  return counts;
}

const scenarios = {
  async cold({ app, runs }) {
    const session = makeSession(app);
    const step = async (i) => {
      await quit();
      await sleep(1500);
      return session.open(i % 2 ? B : A, COLD);
    };
    await series(2, step); // unrecorded warm-up: the first launches of a new build pay one-off verification costs
    const result = await series(runs, step);
    await quit();
    return { ...result, stages: stages(result.reports), via: countBy(result.reports, 'via') };
  },

  async warm({ app, runs }) {
    const session = makeSession(app);
    const setup = await session.launch(A);
    await sleep(1000);
    const result = await series(runs, async (i) => {
      const report = await session.open(i % 2 ? A : B, WARM);
      await sleep(300);
      return report;
    });
    await quit();
    return { ...result, lost: [...setup.failures, ...result.lost], via: countBy(result.reports, 'via') };
  },

  async 'warm-nowindow'({ app, runs }) {
    const session = makeSession(app);
    // The window closes after every report, so each later open finds the app running with no window.
    const setup = await session.launch(A, { ALVA_BENCH_CLOSE: '1' });
    await sleep(1000);
    const result = await series(runs, async (i) => {
      const report = await session.open(i % 2 ? A : B, COLD);
      await sleep(1000);
      return report;
    });
    await quit();
    return {
      ...result,
      lost: [...setup.failures, ...result.lost],
      stages: stages(result.reports).slice(2),
      via: countBy(result.reports, 'via'),
    };
  },

  async switch({ app }) {
    const session = makeSession(app);
    const { value: report, failures } = await session.launch(A, { ALVA_BENCH_SCENARIO: 'switch' }, 30_000);
    await quit();
    if (report.js.scenario !== 'switch') throw new Error(`expected a switch report, got ${report.js.scenario}`);
    return { samples: report.js.samples, reports: [], lost: failures };
  },

  async typing({ app }) {
    const session = makeSession(app);
    const { value: report, failures } = await session.launch(BIG, { ALVA_BENCH_SCENARIO: 'typing' }, 90_000);
    await quit();
    if (report.js.scenario !== 'typing') throw new Error(`expected a typing report, got ${report.js.scenario}`);
    return { samples: report.js.samples, reports: [], lost: failures, method: report.js.method };
  },

  async size({ app }) {
    const total = (dir) =>
      readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
        const path = join(dir, entry.name);
        if (entry.isSymbolicLink()) return sum;
        return sum + (entry.isDirectory() ? total(path) : statSync(path).size);
      }, 0);
    return { samples: [total(app) / 1_000_000], reports: [], lost: [] };
  },
};

function summarise(name, result) {
  const limits = LIMITS[name];
  const stat = { median: median(result.samples), p95: p95(result.samples) };
  return {
    name,
    ...limits,
    median: round(stat.median),
    p95: round(stat.p95),
    min: round(Math.min(...result.samples)),
    max: round(Math.max(...result.samples)),
    ok: result.samples.length,
    lost: result.lost.length,
    lostReasons: result.lost,
    verdict: verdict(stat, limits, limits.p95Target),
    stages: result.stages,
    via: result.via,
    method: result.method,
    samples: result.samples.map(round),
  };
}

function table(rows) {
  const out = [
    '| Moment | Median | p95 | Target | Must not exceed | Samples | Verdict |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const samples = r.lost ? `${r.ok} (${r.lost} lost)` : `${r.ok}`;
    out.push(
      `| ${r.label} | ${r.median} ${r.unit} | ${r.p95} ${r.unit} | ${r.target}${r.p95Target ? ' (p95)' : ''} | ${r.limit} | ${samples} | ${r.verdict} |`,
    );
  }
  for (const r of rows.filter((row) => row.stages)) {
    out.push('', `${r.label}, median per stage (ms):`);
    for (const stage of r.stages) out.push(`  ${String(stage.median).padStart(7)}  ${stage.name}`);
  }
  for (const r of rows.filter((row) => row.via)) out.push('', `${r.label}: delivered ${JSON.stringify(r.via)}`);
  for (const r of rows.filter((row) => row.method)) out.push('', `${r.label}: input method ${r.method}`);
  for (const r of rows.filter((row) => row.lost)) {
    out.push('', `${r.label}: ${r.lost} lost`);
    for (const reason of r.lostReasons) out.push(`  - ${reason}`);
  }
  return out.join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!existsSync(options.app)) throw new Error(`no app at ${options.app}; build it with: pnpm tauri build --bundles app`);
  if (!existsSync(A)) throw new Error('no fixtures; create them with: pnpm fixtures');

  const rows = [];
  for (const name of [...new Set(options.scenarios)]) {
    process.stderr.write(`running ${name}...\n`);
    try {
      rows.push(summarise(name, await scenarios[name](options)));
    } catch (err) {
      await quit();
      rows.push(summarise(name, { samples: [], reports: [], lost: [err.message] }));
      process.stderr.write(`  ${name} failed: ${err.message}\n`);
    }
  }

  console.log(table(rows));
  const dir = resolve(ROOT, 'bench/results');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, `${JSON.stringify({ runs: options.runs, rows }, null, 2)}\n`);
  process.stderr.write(`\nresults written to bench/results/\n`);
  if (rows.some((row) => row.verdict === 'FAIL')) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
