// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The build's settings, and the policy the built page carries.
//
// What it is for. Vite needs little telling to build this page: the settings
// are the few lines of the export. Most of this module is the page's
// Content-Security-Policy, which a plugin writes into the built page. Two
// smaller plugins keep the sculpt out of the page's script.
//
// How it is run. Vite loads it for `npm run dev`, `npm run build` and
// `npm run preview`.
//
// The idea. The policy is a table, CSP below. The plugin adds to it the hashes
// of the inline scripts in index.html, which it works out from the HTML as
// built, and writes the result into the page. A module named *.const.js is
// run here, in the build, and the page gets what it exports as literals.
//
// What it leaves out. The horse's mesh is baked before Vite runs
// (tools/bake.mjs, in `npm run build`). preview.html is a development page:
// the dev server serves it, and the build does not take it in.
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { defineConfig } from 'vite';

// Content-Security-Policy and referrer policy for the built page. GitHub
// Pages cannot send headers, so both go in <meta> tags (which cannot carry
// frame-ancestors, sandbox or report-uri). The inline scripts in index.html
// are allowed by their SHA-256 hashes, worked out here from the final HTML, so
// editing one cannot silently leave it blocked. Build only: the dev server
// (with its injected HMR client) runs without a policy.
// A new kind of resource (a font file, a fetch to another host, WebAssembly)
// needs its directive here; the smoke test fails on any violation.
const CSP = {
  'default-src': ["'none'"],
  'script-src': ["'self'"], // plus the inline scripts' hashes
  'style-src': ["'self'"], // lil-gui's stylesheet is a file too (src/style.css)
  'worker-src': ["'self'", 'blob:'], // src/support.js probes module workers with a blob: URL
  'connect-src': ["'self'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'", 'data:'], // lil-gui's icon font is a data: URL
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};

export default defineConfig({
  base: './',
  plugins: [cspMeta(), constModules(), sculptStaysOut()],
  build: {
    target: 'es2022',
    rolldownOptions: {
      input: {
        main: import.meta.dirname + '/index.html',
      },
    },
  },
  // a worker is a build of its own, with its own plugins
  worker: { format: 'es', plugins: () => [constModules()] },
  server: { host: '127.0.0.1', port: 5173 },
});

// Writes the policy and the referrer policy into the built page's <head>.
function cspMeta() {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [...html.matchAll(/<script\b(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
          (m) => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`,
        );
        const policy = Object.entries(CSP)
          .map(([k, v]) => [k, ...v, ...(k === 'script-src' ? hashes : [])].join(' '))
          .join('; ');
        const charset = '<meta charset="utf-8" />';
        if (!html.includes(charset)) throw new Error(`csp-meta: ${charset} not found in index.html`);
        // straight after the charset, before anything the policy governs
        return html.replace(
          charset,
          `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />` +
            `\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`,
        );
      },
    },
  };
}

// Runs each module named *.const.js and gives the build its exports as
// literals in the module's place, so what the module imports to work them out
// stays out of the page (src/horse/sculpt.const.js). An export that JSON does
// not carry whole, a function or a typed array or NaN, stops the build. The
// dev server has no such step and serves the module as it stands.
function constModules() {
  return {
    name: 'const-modules',
    apply: 'build',
    async load(id) {
      if (!id.endsWith('.const.js')) return null;
      const made = await import(pathToFileURL(id).href);
      return Object.entries(made)
        .map(([name, value]) => {
          const text = JSON.stringify(value);
          if (text === undefined || !isDeepStrictEqual(JSON.parse(text), value)) throw new Error(`const-modules: ${name} of ${id} is not a value JSON carries whole`);
          return `export const ${name} = ${text};`;
        })
        .join('\n');
    },
  };
}

// Stops the build when the sculpt, the field that evaluates it or the bake is
// in the page's own script again. They belong to the worker, which is a build
// of its own and does not pass here. The size budget alone would let 8 kB
// back in while it has the room (docs/research/render-perf.md, P1).
function sculptStaysOut() {
  const BAKE_ONLY = /\/src\/horse\/(anatomy|sdf|bake)\.js$/;
  return {
    name: 'sculpt-stays-out',
    apply: 'build',
    generateBundle(options, bundle) {
      for (const chunk of Object.values(bundle)) {
        const found = chunk.type === 'chunk' && chunk.moduleIds.find((id) => BAKE_ONLY.test(id));
        if (found) this.error(`${found} is in the page's script (${chunk.fileName}): the page takes what it needs of the sculpt from src/horse/sculpt.const.js`);
      }
    },
  };
}
