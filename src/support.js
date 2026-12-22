// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// What this browser and device can do: the features the page cannot run
// without (WebGL 2, module workers), and the traits that pick defaults (touch
// screen, phone or tablet, little memory).

// Feature checks, run once before the renderer is created.
export function detectSupport() {
  const nav = typeof navigator === 'undefined' ? {} : navigator;
  const gl = webgl2();
  const touchPoints = nav.maxTouchPoints || 0;
  const coarse = media('(pointer: coarse)');
  const anyFine = media('(any-pointer: fine)');
  const ua = nav.userAgent || '';
  // iPadOS Safari reports itself as a Mac; its touch points give it away
  const tablet = /iPad|Tablet/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1) || (/Android/.test(ua) && !/Mobile/.test(ua));
  const phone = nav.userAgentData?.mobile ?? /Android.*Mobile|iPhone|iPod|Mobile Safari|IEMobile|Opera Mini/.test(ua);
  const s = {
    browser: browserName(ua),
    webgl2: gl.ok,
    webgl2Blocked: gl.blocked,
    floatTarget: gl.floatTarget, // render targets in half float (HDR before grading)
    maxTexture: gl.maxTexture,
    maxDraw: gl.maxDraw, // the largest drawing buffer side (texture, renderbuffer, viewport)
    // WebGL 2 promises at least 15 varying vectors; fewer means the browser
    // reports made-up minimums (Firefox's resist fingerprinting says 8), and
    // shaders that fit the real GPU fail to build
    spoofedLimits: gl.ok && gl.maxVaryings < 15,
    moduleWorker: moduleWorkers(),
    indexedDB: typeof indexedDB !== 'undefined',
    // a touch screen is the main input: show the on-screen controls
    touch: coarse || (touchPoints > 0 && !anyFine),
    mobile: phone || tablet,
    memoryGB: nav.deviceMemory ?? null, // Chromium only, rounded and capped at 8
  };
  s.lowEnd = s.mobile || (s.memoryGB != null && s.memoryGB <= 4);
  s.missing = [];
  if (!s.webgl2) s.missing.push(s.webgl2Blocked ? 'webgl2-blocked' : 'webgl2');
  if (!s.moduleWorker) s.missing.push('module-worker');
  return s;
}

// The mesh detail to start with when the URL does not ask for one: phones,
// tablets and devices with 4 GB or less bake and draw the light version.
export function defaultQuality(s) {
  return s.lowEnd ? 'low' : 'medium';
}

// Plain-language lines for what is missing, for the loader's message.
export function describeMissing(s) {
  const lines = [];
  for (const m of s.missing) {
    if (m === 'webgl2') lines.push('It has no WebGL 2, the 3D graphics the horse is drawn with.');
    if (m === 'webgl2-blocked')
      lines.push('WebGL 2 is turned off or blocked. Turn on hardware (graphics) acceleration in the browser settings, or try another browser.');
    if (m === 'module-worker') lines.push('It cannot run module workers, which build the horse in the background.');
  }
  return lines;
}

export const SUPPORTED_BROWSERS = 'Current Chrome, Edge, Firefox and Safari show it, on computers, phones and tablets (iPhone and iPad: iOS 16.4 or later).';

function media(q) {
  return typeof matchMedia === 'function' && matchMedia(q).matches;
}

function webgl2() {
  const out = { ok: false, blocked: false, floatTarget: false, maxTexture: 0, maxDraw: 0, maxVaryings: 0 };
  if (typeof WebGL2RenderingContext === 'undefined') return out;
  let gl = null;
  try {
    gl = document.createElement('canvas').getContext('webgl2');
  } catch {
    /* treated as blocked below */
  }
  if (!gl) {
    out.blocked = true; // the browser knows WebGL 2 but will not give a context
    return out;
  }
  out.ok = true;
  out.floatTarget = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  out.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS) || [0, 0];
  out.maxDraw = Math.min(out.maxTexture, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), vp[0], vp[1]);
  out.maxVaryings = gl.getParameter(gl.MAX_VARYING_VECTORS);
  gl.getExtension('WEBGL_lose_context')?.loseContext(); // give the context back
  return out;
}

// A browser that understands { type: 'module' } reads the option; one that
// does not ignores it and would load the bake worker as a classic script.
function moduleWorkers() {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return false;
  let ok = false;
  const url = URL.createObjectURL(new Blob([''], { type: 'text/javascript' }));
  try {
    new Worker(url, {
      get type() {
        ok = true;
        return 'module';
      },
    }).terminate();
  } catch {
    /* the getter has already run if the option is understood */
  }
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return ok;
}

// Name and major version, for messages and the stats overlay. Order matters:
// Edge, Opera and Samsung Internet also say Chrome, and Chrome says Safari.
export function browserName(ua = '') {
  const tests = [
    [/Edg(?:e|A|iOS)?\/(\d+)/, 'Edge'],
    [/OPR\/(\d+)/, 'Opera'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/FxiOS\/(\d+)/, 'Firefox (iOS)'],
    [/CriOS\/(\d+)/, 'Chrome (iOS)'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/Chrom(?:e|ium)\/(\d+)/, 'Chrome'],
    [/Version\/(\d+(?:\.\d+)?).*Safari/, 'Safari'],
  ];
  for (const [re, name] of tests) {
    const m = ua.match(re);
    if (m) return `${name} ${m[1]}`;
  }
  return 'unknown browser';
}
