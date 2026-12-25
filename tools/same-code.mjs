// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Shows that a change to the modules altered no code: only JavaScript comments
// and the place of top-level function declarations.
//
// What it is for. A change that only restyles the source (prose in comments,
// the exported function moved above its helpers, .claude/rules/source-style.md)
// touches many lines, and reading the diff cannot show that none of them
// changed what runs. This compares the code itself.
//
//   node tools/same-code.mjs [--base <commit>] [file...]
//
// Run it from the repository's root. Without files it takes every .js and .mjs
// module under src/, tools/ and tests/ that differs from the base, which is
// origin/main unless --base names another commit. It prints one line per
// module and exits 1 if any of them changed.
//
// The idea. Each module is parsed twice, as it is at the base and as it is in
// the working tree, with the build's own parser. A syntax tree holds no
// comments and no layout once the positions are dropped, so two versions with
// the same tree are the same code. A function declaration is hoisted: where it
// stands in a module changes nothing when the module runs. So a module is
// unchanged when
//   1. both versions hold the same top-level statements, each as often, and
//   2. the statements that are not function declarations stand in the same
//      order.
//
// What it leaves out. It does not judge the comments. A comment inside a
// template string (a shader) is part of a statement, so changing one counts as
// a change, as it should: it ships with the page. A module that is new or gone
// is reported and not compared.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseAst } from 'vite';

const args = process.argv.slice(2);
const base = args[0] === '--base' ? args.splice(0, 2)[1] : 'origin/main';
const files = args.length ? args : changedModules();

let changed = 0;
for (const file of files) {
  const verdict = judge(file);
  if (verdict.startsWith('CHANGED')) changed++;
  console.log(`${verdict.padEnd(9)} ${file}`);
}
if (changed) console.log(`\n${changed} of ${files.length} modules changed in code`);
process.exit(changed ? 1 : 0);

// One module's verdict. The text after "CHANGED" names the first statement
// that differs, which is where to look in the diff.
function judge(file) {
  const before = atBase(file);
  const here = existsSync(file);
  if (before === null) return here ? 'new' : 'no such module';
  if (!here) return 'gone';
  const a = statements(before, file);
  const b = statements(readFileSync(file, 'utf8'), file);
  const difference = differentSet(a, b) || differentOrder(a, b);
  if (difference) return `CHANGED (${difference})`;
  return names(a, true) === names(b, true) ? 'same' : 'same, functions moved';
}

function changedModules() {
  return git('diff', '--name-only', base, '--', 'src', 'tools', 'tests')
    .split('\n')
    .filter((file) => /\.m?js$/.test(file));
}

// The module as the base has it, or null when the base has no such file.
function atBase(file) {
  try {
    return git('show', `${base}:${file}`);
  } catch {
    return null;
  }
}

function git(...command) {
  return execFileSync('git', command, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
}

// A module's top-level statements: each as text that is equal exactly when the
// code is, with a name for the report and whether it is a function
// declaration, exported or not.
function statements(source, file) {
  return parseAst(source, { sourceType: 'module' }, file).body.map((node) => {
    const inner = node.declaration ?? node;
    return {
      isFunction: inner.type === 'FunctionDeclaration',
      name: inner.id?.name ?? inner.declarations?.map((d) => d.id.name ?? 'a pattern').join() ?? node.type,
      text: JSON.stringify(node, (key, value) => (key === 'start' || key === 'end' ? undefined : value)),
    };
  });
}

// Rule 1. Counting, not a set: the same statement twice is not the same code
// as that statement once.
function differentSet(a, b) {
  const count = (list) => {
    const seen = new Map();
    for (const s of list) seen.set(s.text, (seen.get(s.text) ?? 0) + 1);
    return seen;
  };
  const inA = count(a);
  const inB = count(b);
  const odd = [...a, ...b].find((s) => inA.get(s.text) !== inB.get(s.text));
  return odd ? `${odd.name} is new, gone or not as it was` : '';
}

// Rule 2. Everything that is not a function declaration runs when the module
// loads, in the order it stands.
function differentOrder(a, b) {
  const loads = (list) => list.filter((s) => !s.isFunction);
  const before = loads(a);
  const moved = loads(b).find((s, i) => s.text !== before[i].text);
  return moved ? `${moved.name} is not where it was` : '';
}

function names(list, functionsOnly) {
  return list.filter((s) => s.isFunction === functionsOnly).map((s) => s.name).join();
}
