// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Varying rows: how many "varying vectors" a shader program needs, counted
// the way Firefox counts them before it links the program.
//
// What it is for. A varying carries a value from the vertex shader to the
// fragment shader, and a browser has room for a limited number of rows of
// four numbers of them. WebGL 2 says 15 or more, but Firefox with
// resist-fingerprinting on reports 8, the least the first WebGL allowed, and
// refuses a program that needs more, whatever the graphics card could do. The
// smoke test (tests/smoke.mjs) uses this module to show that the programs
// the page builds for such a browser fit. docs/research/far-field.md, "The
// varying rows of each program", has what was measured in Firefox.
//
// How it is used. `varyingRows(vertexSource, fragmentSource)` takes the two
// sources as three.js hands them to the browser and returns the number of
// rows the program needs, with the varyings that were counted.
//
// The idea. Firefox decides in ShaderValidatorResults::CanLinkTo
// (dom/canvas/WebGLShaderValidator.cpp): it lists the varyings that both
// shaders use, adds the built-in inputs the fragment shader uses, and asks
// ANGLE's VariablePacker (src/compiler/translator/VariablePacker.cpp)
// whether the list fits in the rows. Three steps do the same here:
//   1. keep the code the preprocessor keeps, because three.js declares most
//      of its varyings inside #ifdef;
//   2. list the varyings declared in that code and used in it;
//   3. pack them as ANGLE does, into fewer and fewer rows, until they no
//      longer fit.
//
// What it leaves out. It reads the shader's text and does not compile it. A
// varying counts as used when its name stands anywhere in the kept code: in
// a function nobody calls, where Firefox counts it too, and in the body of a
// macro nobody uses, where Firefox does not. So the count can come out above
// Firefox's, and for the shaders three.js writes not below it. It knows the
// #if expressions three.js writes and stops at any other. Varyings in structs
// or interface blocks, and varyings a macro declares, are not read.

export function varyingRows(vertexSource, fragmentSource) {
  const written = new Set(usedVaryings(keptCode(vertexSource), 'out').map((v) => v.name));
  const fragment = keptCode(fragmentSource);
  const varyings = [
    ...usedVaryings(fragment, 'in').filter((v) => written.has(v.name)),
    ...BUILT_IN_INPUTS.filter((v) => mentions(fragment.code + fragment.macroBodies, v.name)),
  ];
  let rows = 0;
  while (!fits(rows, varyings)) rows++;
  return { rows, varyings };
}

// The inputs a fragment shader has without declaring them. Firefox counts the
// ones it uses with the varyings: a whole row for gl_FragCoord.
const BUILT_IN_INPUTS = [
  { name: 'gl_FragCoord', type: 'vec4', count: 1 },
  { name: 'gl_FrontFacing', type: 'bool', count: 1 },
  { name: 'gl_PointCoord', type: 'vec2', count: 1 },
];

// Step 1, the preprocessor. It walks the lines, follows #define and #undef,
// and keeps a line when every conditional around it holds. The directives
// themselves go; the body of a #define is kept apart, so that a name in it
// still counts as a use but cannot read as a declaration.
function keptCode(source) {
  const state = { macros: new Map(), open: [], code: [], macroBodies: [] };
  for (const line of source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ' ').split('\n')) {
    const [, name, rest] = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line) ?? [];
    if (name) DIRECTIVES[name]?.(state, rest);
    else if (kept(state)) state.code.push(line);
  }
  return { code: state.code.join('\n'), macroBodies: state.macroBodies.join('\n') };
}

// `open` holds the conditionals the line is inside, innermost last, each with
// whether its present branch is kept (`on`), whether the code around it is
// (`outer`) and whether one of its branches has been kept already (`done`).
const kept = (state) => state.open.at(-1)?.on ?? true;

const DIRECTIVES = {
  ifdef: (state, name) => enter(state, () => state.macros.has(name)),
  ifndef: (state, name) => enter(state, () => !state.macros.has(name)),
  if: (state, expression) => enter(state, () => truth(expression, state.macros)),
  elif: (state, expression) => nextBranch(state, () => truth(expression, state.macros)),
  else: (state) => nextBranch(state, () => true),
  endif: (state) => state.open.pop(),
  define: (state, rest) => kept(state) && define(state, rest),
  undef: (state, name) => kept(state) && state.macros.delete(name),
};

// A condition is only worked out where its answer matters: one in code that
// is left out anyway may name what was never defined.
function enter(state, holds) {
  const outer = kept(state);
  const on = outer && holds();
  state.open.push({ outer, on, done: on });
}

function nextBranch(state, holds) {
  const conditional = state.open.at(-1);
  conditional.on = conditional.outer && !conditional.done && holds();
  conditional.done ||= conditional.on;
}

// A macro with parameters, `#define saturate( a ) …`, has no value an #if
// could ask for, so only its body is kept.
function define(state, rest) {
  const [, name, parameters, body] = /^(\w+)(\([^)]*\))?\s*(.*)$/.exec(rest);
  state.macros.set(name, parameters ? '' : body);
  state.macroBodies.push(body);
}

// An #if expression, as far as three.js writes them: whole numbers,
// defined(), macros that stand for a number, !, comparisons, && and ||, with
// brackets. Each level of the grammar is a function that reads what it needs
// from the list of tokens and returns a number.
function truth(expression, macros) {
  const plain = expression
    .replace(/\bdefined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g, (all, inBrackets, bare) => (macros.has(inBrackets ?? bare) ? '1' : '0'))
    .replace(/\b[A-Za-z_]\w*/g, (name) => numberOf(name, macros));
  if (/[^\d\s()!&|=<>]/.test(plain)) throw new Error(`varying rows: cannot work out #if ${expression}`);
  return eitherOf({ tokens: plain.match(/\d+|\|\||&&|[=!<>]=|[()!<>]/g) ?? [], at: 0 }) !== 0;
}

// A macro may stand for another one; a name that is not a macro counts as 0,
// as the preprocessor has it.
function numberOf(name, macros) {
  let value = name;
  for (let depth = 0; depth < 8 && macros.has(value); depth++) value = macros.get(value);
  return /^\d+$/.test(value) ? value : '0';
}

function eitherOf(read) {
  return joined(read, '||', bothOf, (left, right) => left !== 0 || right !== 0);
}

function bothOf(read) {
  return joined(read, '&&', compared, (left, right) => left !== 0 && right !== 0);
}

// || and && read alike: a run of the level below with the operator between.
function joined(read, operator, operand, holds) {
  let value = operand(read);
  while (read.tokens[read.at] === operator) {
    read.at++;
    value = Number(holds(value, operand(read)));
  }
  return value;
}

const COMPARISONS = {
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
};

function compared(read) {
  const left = single(read);
  const compare = COMPARISONS[read.tokens[read.at]];
  if (!compare) return left;
  read.at++;
  return Number(compare(left, single(read)));
}

function single(read) {
  const token = read.tokens[read.at++];
  if (token === '!') return Number(single(read) === 0);
  if (token !== '(') return Number(token);
  const value = eitherOf(read);
  read.at++; // the closing bracket
  return value;
}

// Step 2, the varyings. A declaration is a statement of its own that starts
// with the stage's keyword: `out` in a vertex shader, `in` in a fragment
// shader, and `varying` in both, which three.js defines as the one or the
// other. The look-behind keeps a function's `in` and `out` parameters out:
// they follow a bracket or a comma. A varying is used when its name stands
// anywhere else in the kept code.
function usedVaryings({ code, macroBodies }, keyword) {
  const declaration = new RegExp(
    String.raw`(?<=(?:^|[;{}])\s*)(?:(?:flat|smooth|centroid|invariant)\s+)*(?:varying|${keyword})\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;(){}]+);`,
    'g',
  );
  const declared = [...code.matchAll(declaration)].flatMap(([, type, names]) => names.split(',').map((name) => declarator(type, name)));
  const rest = code.replace(declaration, ' ') + macroBodies;
  return declared.filter((v) => mentions(rest, v.name));
}

// One name of a declaration, with the length of its array if it is one.
function declarator(type, text) {
  const [, name, length = '1'] = /^\s*(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*$/.exec(text) ?? [];
  if (!name || !SHAPE.has(type)) throw new Error(`varying rows: cannot read the varying "${type} ${text.trim()}"`);
  return { name, type, count: Number(length) };
}

const mentions = (text, name) => new RegExp(String.raw`\b${name}\b`).test(text);

// Step 3, the packing, after VariablePacker::checkExpandedVariablesWithinPackingLimits
// in ANGLE, which follows appendix A.7 of the GLSL ES 1.00 specification. A
// row has four columns. The types are packed in the order of this table,
// arrays before single ones: `wide` is how many columns of a row a type
// takes, `tall` how many rows.
const SHAPE = new Map(
  [
    [['mat4', 'mat2x4', 'mat3x4', 'mat4x2', 'mat4x3'], 4, 4],
    [['mat2'], 4, 2],
    [['vec4', 'ivec4', 'uvec4', 'bvec4'], 4, 1],
    [['mat3', 'mat2x3', 'mat3x2'], 3, 3],
    [['vec3', 'ivec3', 'uvec3', 'bvec3'], 3, 1],
    [['vec2', 'ivec2', 'uvec2', 'bvec2'], 2, 1],
    [['float', 'int', 'uint', 'bool'], 1, 1],
  ].flatMap(([types, wide, tall], order) => types.map((type) => [type, { order, wide, tall }])),
);

// Whether the varyings fit in `maxRows` rows. The four-wide ones take whole
// rows from the top. The three-wide ones take the next rows and leave the
// last column free. The two-wide ones fill columns 0 and 1 of the rows below
// those, and only when these are used up columns 2 and 3, from the bottom
// row upwards. The single numbers go into the gaps that are left. `rows`
// holds one bit for each taken column, column 0 the highest.
function fits(maxRows, varyings) {
  const sized = varyings
    .map((v) => ({ ...SHAPE.get(v.type), rows: SHAPE.get(v.type).tall * v.count, count: v.count }))
    .sort((a, b) => a.order - b.order || b.count - a.count);
  const rowsOf = (wide) => sized.filter((v) => v.wide === wide).map((v) => v.rows);
  const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
  const whole = sum(rowsOf(4));
  const threes = sum(rowsOf(3));
  if (whole + threes > maxRows) return false;

  const below = maxRows - whole - threes;
  let left = 0;
  let right = 0;
  for (const n of rowsOf(2)) {
    if (left + n <= below) left += n;
    else if (right + n <= below) right += n;
    else return false;
  }

  const rows = new Array(maxRows).fill(0);
  take(rows, 0, whole, 0, 4);
  take(rows, whole, threes, 0, 3);
  take(rows, whole + threes, left, 0, 2);
  take(rows, maxRows - right, right, 2, 2);
  return rowsOf(1).every((n) => placeSingles(rows, n));
}

function take(rows, top, count, column, wide) {
  const columns = ((0xf << (4 - wide)) & 0xf) >> column;
  for (let row = top; row < top + count; row++) rows[row] |= columns;
}

// A number, or an array of `n` of them one below the other, goes into the
// smallest gap of any column that holds it: the first such gap of the first
// such column.
function placeSingles(rows, n) {
  let best = null;
  for (let column = 0; column < 4; column++) {
    const gap = smallestGap(rows, column, n);
    if (gap && (!best || gap.size < best.size)) best = { ...gap, column };
  }
  if (best) take(rows, best.top, n, best.column, 1);
  return best !== null;
}

// The smallest run of free rows in a column that is at least `n` long. The
// loop runs one row past the end, which closes a run that reaches the last
// row.
function smallestGap(rows, column, n) {
  const taken = 8 >> column;
  let best = null;
  let start = -1;
  for (let row = 0; row <= rows.length; row++) {
    const free = row < rows.length && (rows[row] & taken) === 0;
    if (free && start < 0) start = row;
    if (free || start < 0) continue;
    const size = row - start;
    if (size >= n && (!best || size < best.size)) best = { top: start, size };
    start = -1;
  }
  return best;
}
