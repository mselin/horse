# Research: DevOps and security

Status: IN PROGRESS (milestone 2: evidence gathered incl. zizmor/actionlint and CSP browser tests; sources and proposals next).

## Assignment

Audit and research the project's DEVOPS and SECURITY posture and propose improvements. Cover: (1) dependencies — `npm audit`, `npm outdated`, lockfile hygiene, Dependabot (today only github-actions is configured: is npm missing?), Renovate vs Dependabot, `npm ci --ignore-scripts`, provenance/`npm audit signatures`; (2) GitHub Actions — the workflow in .github/workflows/ci.yml (SHA pinning, permissions, persist-credentials, concurrency, caching, Pages deploy), static analysis of workflows (zizmor, actionlint), OpenSSF Scorecard, CodeQL for JavaScript, secret scanning and push protection, branch protection/rulesets (read them with `gh api` GETs), signed commits, environment protection for Pages, artifact attestations / SLSA provenance for the built site; (3) the deployed site — security headers actually served (check https://mselin.github.io/horse/ with curl -sI), what GitHub Pages can and cannot set, a Content-Security-Policy via <meta> that works with this app (Vite module workers, blob: workers?, inline styles from lil-gui, WebGL), Subresource Integrity, third-party requests (are any external hosts loaded at runtime? grep the source), Permissions-Policy, referrer policy, HTTPS enforcement; (4) test and release quality in CI — visual regression screenshots, performance budget (bundle size, Lighthouse CI), npm script hygiene, Node version pinning (.nvmrc / engines), reproducible builds, release tagging/changelog; (5) repository hygiene — LICENSE/THIRD_PARTY_NOTICES, SECURITY.md, CODEOWNERS, the public `video-snippets` branch that holds third-party documentary footage (legal/licence risk; already flagged once to the owner — give a concrete recommendation), large files in history. For each proposal: current state with evidence (file:line, command output), impact (High/Medium/Low), effort (S under a day, M a few days, L a week+), risk of breaking CI or the site, exact change (e.g. YAML snippet), how to verify. Cite sources with URLs; mark anything you only saw as a search summary (not fetched) as "(search summary)".

## Findings (raw, milestone 1)

- `npm audit`: 0 vulnerabilities. `npm outdated`: playwright 1.63.0 → 1.65.1, vite 8.3.8 → 8.4.0.
- `npm audit signatures`: fails here with TUF 403 (proxy blocks the Sigstore TUF CDN); registry `dist` metadata checked by hand: vite, rolldown, playwright, playwright-core, postcss carry provenance attestations; three, lil-gui, lightningcss carry signatures but no provenance.
- Lockfile: v3, 51 entries all from registry.npmjs.org; root `"license": "MIT"` disagrees with package.json `GPL-3.0-or-later` (lockfile not regenerated since the licence change). Only install script in the tree: `fsevents` (optional, macOS).
- Clean `git archive origin/main` + `npm ci --ignore-scripts` + `npm run build` gives byte-identical files to the deployed site (sha256 of index.html, main-ByeMN4PV.js, horse.worker-8CzAFvK7.js, main-Cz2XqNr-.css all match). `npm run test:motion` passes on that install.
- Repo: public; secret scanning + push protection enabled; non-provider patterns and validity checks disabled; Dependabot alerts disabled; Dependabot security updates disabled; code scanning default setup `not-configured` (languages detected: actions, javascript-typescript); private vulnerability reporting disabled; squash and rebase merges allowed alongside merge commits; repo size 162 MB (video-snippets branch: 22 clips, 166 MB).
- Ruleset 27807252 "Default" on `~DEFAULT_BRANCH`: deletion, non_fast_forward, pull_request (0 approvals), required checks "Build and browser smoke test" and "All checks passed" (integration 15368 = GitHub Actions); bypass actor RepositoryRole 5 (admin) with bypass_mode "always".
- Site headers (curl -sI https://mselin.github.io/horse/): no CSP, no HSTS seen, no X-Content-Type-Options, no Referrer-Policy, no Permissions-Policy; `access-control-allow-origin: *`, `cache-control: max-age=600`.

- zizmor 1.33.1 (offline, auditor persona): 1 medium `dependabot-cooldown` (.github/dependabot.yml:4), 1 low `undocumented-permissions` (ci.yml:77-78). Online audits not possible here (github.com API 401/403).
- actionlint 1.7.12 with shellcheck: no findings.
- All 4 action SHAs match their tags (git ls-remote) and are the latest semver tags.
- CSP browser tests (headless Chromium, built site from origin/main, scratch `csp/`): policy A (hashes for both inline scripts, `style-src 'self' 'unsafe-inline'`, `worker-src 'self' blob:`) → 0 violations, canter renders, perf overlay ok. Without `blob:` → worker-src violation from the module-worker probe (src/support.js:87) + console error (would fail smoke test). `style-src 'self'` → lil-gui's injected `<style>` blocked, GUI unstyled; Chrome suggests `'sha256-GPcb46aMt2quOKjO/TznNglFr90UKJODxvEItdr5GMg='`; with that hash → 0 violations; no-WebGL2 path also 0 violations. Alternative: `injectStyles: false` + `import '../node_modules/lil-gui/dist/lil-gui.css'` (package exports block `lil-gui/dist/lil-gui.css`) → `style-src 'self'` works, 0 violations.
- Inline script hashes (same in source and dist): classic `'sha256-MtFC/66xy6W7eMWCCCD3RNKkvq+0qRQ1cJOfHnBPfiU='`, nomodule `'sha256-eHCZhwxWMXdthGYuqXAFNE/U1i66W8FUb/RqpX80OaQ='`.
- Commits: all 72 on main verified (GitHub/web-flow and session signing); the two video commits on video-snippets are unverified (unknown_key).
- Runs: 15 recent main deploys; 2 needed the second deploy-pages try (46081190593, 44956238804). First-ever main push failed at Publish (Pages not yet configured). Dependabot (github-actions) ran once, no PRs.
- No PR ref (refs/pull/1..18/head) contains the video commits; 0 forks.

## Changes

None, research only.

## Verification

(see raw findings; full list to follow)

## Open questions

(to follow)
