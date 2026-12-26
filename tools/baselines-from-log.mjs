// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Writes the smoke test's candidate frames from a log back into
// tests/baselines/.
//
// What it is for. The baselines have to come from the CI machine. This tool is
// for when the run's artifact, which holds them as files, is not at hand: the
// smoke test also prints each frame that does not match (or has no baseline)
// as "baseline-candidate <name> i/n <base64>" lines (tests/smoke.mjs).
//
// How it is run. From the repository's root, with the log as a file or on
// standard input:
//   gh run view <run id> --log > ci.log   (or the job's log from the web page)
//   node tools/baselines-from-log.mjs ci.log
//
// The idea. A frame's lines are numbered, so they are put back in order
// wherever they stand in the log. A frame is written only when all of its
// lines are there and together they make a PNG.
//
// What it leaves out. It does not ask whether a frame is the look that was
// meant: it writes every complete candidate over its baseline. That is for
// the person who runs it to judge, from the candidates and the diffs.
import { readFileSync, writeFileSync } from 'node:fs';
import { decodePng } from '../tests/baseline.mjs';

// Each frame's lines, by number.
const log = readFileSync(process.argv[2] ?? 0, 'utf8');
const parts = new Map();
for (const m of log.matchAll(/baseline-candidate (\S+) (\d+)\/(\d+) ([A-Za-z0-9+/=]+)\s*$/gm)) {
  const [, name, i, n, data] = m;
  if (!parts.has(name)) parts.set(name, new Array(+n).fill(null));
  parts.get(name)[+i - 1] = data;
}

// Nothing to write is an error; so is a frame with a line missing, which is
// skipped while the others are written.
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
