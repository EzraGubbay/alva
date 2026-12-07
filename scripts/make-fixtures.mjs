// Writes the benchmark documents: two of about 50 KB and one of about 1 MB.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeMarkdown } from './lib/fixture.mjs';

const FIXTURES = [
  { name: 'a-50k.md', seed: 1, bytes: 50_000 },
  { name: 'b-50k.md', seed: 2, bytes: 50_000 },
  { name: 'c-1m.md', seed: 3, bytes: 1_048_576 },
];

const dir = resolve(import.meta.dirname, '../bench/fixtures');
mkdirSync(dir, { recursive: true });
for (const { name, seed, bytes } of FIXTURES) {
  const text = makeMarkdown(seed, bytes);
  writeFileSync(resolve(dir, name), text);
  console.log(`${name}  ${Buffer.byteLength(text)} bytes`);
}
