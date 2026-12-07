// Opens a file in the built app and prints what the app reports is on screen. It stands in for a screenshot.
//
//   pnpm probe <file.md> [--steps raw,reading,theme:dark] [--app <Alva.app>] [--keep]
//
// One report is printed for the opened document, then one after each step.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { waitForLine } from './lib/log.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? null : args.splice(at, 2)[1];
};
const steps = option('--steps') ?? '';
const app = resolve(option('--app') ?? join(ROOT, 'src-tauri/target/release/bundle/macos/Alva.app'));
const keep = args.includes('--keep');
const file = args.find((arg) => !arg.startsWith('--'));

if (!file || !existsSync(file)) {
  console.error('usage: pnpm probe <file.md> [--steps raw,reading,theme:dark] [--app <Alva.app>] [--keep]');
  process.exit(2);
}
if (!existsSync(app)) {
  console.error(`no app at ${app}; build it with: pnpm tauri build --bundles app`);
  process.exit(2);
}

const quit = () => {
  try {
    execFileSync('pkill', ['-x', 'alva'], { stdio: 'ignore' });
  } catch {
    // Not running.
  }
};

quit();
await new Promise((done) => setTimeout(done, 1200));
const log = join(mkdtempSync(join(tmpdir(), 'alva-probe-')), 'probe.jsonl');
const openArgs = ['-a', app, resolve(file), '--env', `ALVA_BENCH_LOG=${log}`, '--env', 'ALVA_BENCH_SCENARIO=probe'];
if (steps) openArgs.push('--env', `ALVA_BENCH_STEPS=${steps}`);
spawn('open', openArgs, { stdio: 'ignore' });

const reports = [];
let failed = false;
try {
  for (let i = 0; i <= steps.split(',').filter(Boolean).length; i++) {
    reports.push((await waitForLine(log, i, 30_000)).js);
  }
} catch (err) {
  console.error(err.message);
  failed = true;
}
console.log(JSON.stringify(reports, null, 2));
if (!keep) quit();
process.exit(failed ? 1 : 0);
