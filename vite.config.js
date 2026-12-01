// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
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
