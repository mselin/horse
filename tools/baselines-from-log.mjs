// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Writes the smoke test's candidate frames from a log back into
// tests/baselines/, for when the baselines must come from the CI machine and
// the run's artifact is not at hand. The smoke test prints each frame that
// does not match (or has no baseline) as "baseline-candidate <name> i/n
// <base64>" lines (tests/smoke.mjs).
//   gh run view <run id> --log > ci.log   (or the job's log from the web page)
//   node tools/baselines-from-log.mjs ci.log
import { readFileSync, writeFileSync } from 'node:fs';
import { decodePng } from '../tests/baseline.mjs';

const log = readFileSync(process.argv[2] ?? 0, 'utf8');
const parts = new Map();
for (const m of log.matchAll(/baseline-candidate (\S+) (\d+)\/(\d+) ([A-Za-z0-9+/=]+)\s*$/gm)) {
  const [, name, i, n, data] = m;
  if (!parts.has(name)) parts.set(name, new Array(+n).fill(null));
  parts.get(name)[+i - 1] = data;
}
if (!parts.size) {
  console.error('no baseline-candidate lines in the log');
  process.exit(1);
}
for (const [name, chunks] of parts) {
  if (chunks.includes(null)) {
    console.error(`${name}: ${chunks.filter((c) => c === null).length} of ${chunks.length} lines missing, skipped`);
    process.exitCode = 1;
    continue;
  }
  const png = Buffer.from(chunks.join(''), 'base64');
  const { width, height } = decodePng(png); // throws if the lines do not make a PNG
  writeFileSync(`tests/baselines/${name}.png`, png);
  console.log(`tests/baselines/${name}.png: ${width}×${height}`);
}
