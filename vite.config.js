// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The build's settings, and the policy the built page carries.
//
// What it is for. Vite needs little telling to build this page: the settings
// are the few lines of the export. Most of this module is the page's
// Content-Security-Policy, which a plugin writes into the built page.
//
// How it is run. Vite loads it for `npm run dev`, `npm run build` and
// `npm run preview`.
//
// The idea. The policy is a table, CSP below. The plugin adds to it the hashes
// of the inline scripts in index.html, which it works out from the HTML as
// built, and writes the result into the page.
//
// What it leaves out. The horse's mesh is baked before Vite runs
// (tools/bake.mjs, in `npm run build`). preview.html is a development page:
// the dev server serves it, and the build does not take it in.
import { createHash } from 'node:crypto';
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
  plugins: [cspMeta()],
  build: {
    target: 'es2022',
    rolldownOptions: {
      input: {
        main: import.meta.dirname + '/index.html',
      },
    },
  },
  worker: { format: 'es' },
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
