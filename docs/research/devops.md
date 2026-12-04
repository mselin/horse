# Research: DevOps and security

Research report from 2026-11-30, made against `main` at ebd099e; file:line references are as of that commit. The ranked list across all four areas is [`docs/IMPROVEMENTS.md`](../IMPROVEMENTS.md). Scratch scripts and captures mentioned below lived in a session scratch directory, written `<scratch>` here, which is not kept; each is described well enough to be rewritten.

## Scope

Audit and research the project's DEVOPS and SECURITY posture and propose improvements. Cover: (1) dependencies — `npm audit`, `npm outdated`, lockfile hygiene, Dependabot (today only github-actions is configured: is npm missing?), Renovate vs Dependabot, `npm ci --ignore-scripts`, provenance/`npm audit signatures`; (2) GitHub Actions — the workflow in .github/workflows/ci.yml (SHA pinning, permissions, persist-credentials, concurrency, caching, Pages deploy), static analysis of workflows (zizmor, actionlint), OpenSSF Scorecard, CodeQL for JavaScript, secret scanning and push protection, branch protection/rulesets (read them with `gh api` GETs), signed commits, environment protection for Pages, artifact attestations / SLSA provenance for the built site; (3) the deployed site — security headers actually served (check https://mselin.github.io/horse/ with curl -sI), what GitHub Pages can and cannot set, a Content-Security-Policy via <meta> that works with this app (Vite module workers, blob: workers?, inline styles from lil-gui, WebGL), Subresource Integrity, third-party requests (are any external hosts loaded at runtime? grep the source), Permissions-Policy, referrer policy, HTTPS enforcement; (4) test and release quality in CI — visual regression screenshots, performance budget (bundle size, Lighthouse CI), npm script hygiene, Node version pinning (.nvmrc / engines), reproducible builds, release tagging/changelog; (5) repository hygiene — LICENSE/THIRD_PARTY_NOTICES, SECURITY.md, CODEOWNERS, the public `video-snippets` branch that holds third-party documentary footage (legal/licence risk; already flagged once to the owner — give a concrete recommendation), large files in history. For each proposal: current state with evidence (file:line, command output), impact (High/Medium/Low), effort (S under a day, M a few days, L a week+), risk of breaking CI or the site, exact change (e.g. YAML snippet), how to verify. Cite sources with URLs; mark anything you only saw as a search summary (not fetched) as "(search summary)".

## Findings

### Summary

The repository starts from a good place. Actions are SHA-pinned to their latest tags, the default token is
read-only, checkout credentials are not kept, every job has a timeout, and actionlint is clean. The build
is reproducible: a clean checkout gives files byte-identical to the live site. The site loads nothing from
other hosts. Secret scanning and push protection are on, and all 72 commits on `main` are verified.

The serious gaps are:

1. **Third-party documentary footage is public.** 166 MB of it sits on the `video-snippets` branch.
2. **The publish job runs the whole npm toolchain while it holds the Pages deploy token.**
3. **Nobody is told about npm vulnerabilities.** Dependabot alerts are off, and Dependabot does not watch npm.
4. **The ruleset can be bypassed.** Admins (and any token acting as the owner, including this session's) can
   push straight to `main`, which the README says is blocked.

The site sends no security headers. A `<meta>` Content-Security-Policy that this app passes with zero
violations has been worked out and tested, including the project's own smoke test.

### Current state with evidence

**Dependencies**

- `npm audit` finds 0 vulnerabilities.
- `npm outdated`:
  - playwright 1.63.0 → 1.65.1
  - vite 8.3.8 → 8.4.0
- Lockfile: v3, with 51 entries, all resolved from `registry.npmjs.org`.
  - The only package with an install script is `fsevents`, which is optional and macOS-only.
  - The lockfile root says `"license": "MIT"` (package-lock.json:10), but package.json:15 says
    `GPL-3.0-or-later`. It was not regenerated after the licence change.
- `npm audit signatures` cannot run here: tuf-js gets a 403 because the session proxy blocks the Sigstore TUF
  CDN.
  - Registry metadata checked by hand: vite, rolldown, playwright, playwright-core and postcss have npm
    provenance attestations.
  - three, lil-gui and lightningcss have registry signatures but no provenance.
- There is no `engines` field and no `.nvmrc`. CI hard-codes `node-version: 22` three times (ci.yml:27, 41, 89).
  - Node 22 reaches end of life on 2027-04-30.
  - Node 24 is in maintenance until 2028-04-30.
  - Node 26 has been Active LTS since 2026-10-28.
  - Source: nodejs/Release `schedule.json`. vite requires `^20.19.0 || >=22.12.0`.
- `vite.config.js` uses `build.rollupOptions`, which Vite 8 marks `@deprecated Use rolldownOptions instead`
  (node_modules/vite/dist/node/index.d.ts:2827-2831).

**GitHub Actions (`.github/workflows/ci.yml`)**

Good:

- Workflow-level `permissions: contents: read` (ci.yml:9-10).
- `persist-credentials: false` on all three checkouts.
- Timeouts on every job.
- All four actions are pinned to full SHAs. `git ls-remote` shows each SHA is its tag and the newest
  release:
  - checkout v7.0.1
  - setup-node v7.1.0
  - upload-pages-artifact v5.0.0
  - deploy-pages v5.0.1

Weak:

- **`pages` job (ci.yml:69-114)**
  - It has `pages: write` and `id-token: write` (ci.yml:75-78).
  - It runs `npm ci` and `npm run build` itself (ci.yml:92-93). So every install and build script in the
    dependency tree runs in the job that can mint the Pages OIDC token.
  - It rebuilds instead of publishing the exact `dist/` the smoke test loaded.
  - It needs three `deploy-pages` attempts with sleeps (ci.yml:97-114). 2 of the last 15 main deploys needed
    the second attempt: runs 46081190593 and 44956238804.
- **Concurrency.** `concurrency: ci-${{ github.ref }}` with `cancel-in-progress: true` (ci.yml:12-14) also
  applies to `main`. A second push to `main` cancels a deploy that is already running. GitHub's own Pages
  starter workflow uses `cancel-in-progress: false` "as we want to allow these production deployments to
  complete".
- **HTML validation.** `npx --yes html-validate@11.21.1` (ci.yml:29) pins the top package, but its
  dependencies are resolved fresh on every run, without a lockfile.
- **Required-check comment.** ci.yml:54-55 says "All checks passed" is "the one check that branch protection
  requires". The ruleset actually requires both "Build and browser smoke test" and "All checks passed".

Lint results:

- zizmor 1.33.1 (offline, `--persona auditor`):
  - `warning[dependabot-cooldown]` at .github/dependabot.yml:4 (medium)
  - `help[undocumented-permissions]` at ci.yml:77-78 (low)
  - Nothing else.
- actionlint 1.7.12 with shellcheck: no findings.

Run history:

- 17 successful pushes to `main`, plus 1 failed push: the first one, before Pages existed.
- 20 successful PR runs and 6 PR runs cancelled by newer pushes, plus 1 successful `workflow_dispatch` run.
- 2 Dependabot (github-actions) runs, which opened no PRs.

Caching:

- `cache: npm` is used on `main` pushes and PRs.
- PR caches are scoped to the PR merge ref and cannot write to `main`'s scope. Since 2026, low-trust
  triggers only get read access to the default branch's cache (GitHub docs, dependency-caching). The
  cache-poisoning risk here is therefore low.

**Repository settings (gh api GETs)**

- The repository is public, 162,266 KB, with 0 forks.
- Merge methods: merge, squash and rebase are all allowed. `allow_auto_merge` is true and
  `delete_branch_on_merge` is true.
- Security:
  - Secret scanning: enabled.
  - Push protection: enabled.
  - Non-provider patterns: disabled.
  - Validity checks: disabled.
  - Dependabot alerts: disabled. `GET /vulnerability-alerts` returns 403 "disabled for this repository".
  - Dependabot security updates: disabled.
  - Code scanning default setup: `not-configured`. Languages detected: actions, javascript-typescript.
  - Private vulnerability reporting: `{"enabled":false}`.
- Community profile: 42%. Only README and LICENSE are present: no SECURITY.md, CONTRIBUTING or CODEOWNERS.
  There are no tags and no releases.
- Ruleset 27807252 "Default" (active, on `~DEFAULT_BRANCH`):
  - Rules: `deletion`, `non_fast_forward`, and `pull_request` with 0 approvals and
    `allowed_merge_methods: [merge, squash, rebase]`.
  - `required_status_checks`: "Build and browser smoke test" and "All checks passed", both from integration
    15368 (GitHub Actions), with `strict: false`.
  - **`bypass_actors: [{actor_type: RepositoryRole, actor_id: 5, bypass_mode: "always"}]`** (5 = admin).
    The API answers `current_user_can_bypass: "always"` for the token this session uses.
  - There is no `required_signatures` rule.
  - There is no classic branch protection (404).
- README.md:270-272 says "Pushing straight to `main`, force-pushing and deleting the branch are blocked".
  That is not true for admins, because of the bypass.
- Could not be read through the session proxy (403):
  - Pages settings (HTTPS enforcement)
  - Environments (github-pages branch policy)
  - Actions permissions and allowed actions
  - Secrets, variables, hooks, keys and collaborators
  - Secret-scanning alerts
  These are listed under Open questions.

**Commits and branches**

- All 72 commits on `main` are verified.
- Remote branches: `main`, `research-improvements`, `feature/procedural-horse` (stale, at 7ee7067) and
  `video-snippets`.
- `video-snippets` (head 4a58b5e) holds 22 clips, about 166 MB:
  - 18 are cut from the documentary *Wild Horses of Australia* (YouTube `lgV1CB8Zhf4`), 4K AV1 webm.
  - 4 are stock green-screen clips (YouTube `UR_3cgjCnBA`, probably AI-generated).
  - Two of its commits, b7baeae and 2c19ab4, are unverified.
  - No `refs/pull/*/head` contains these commits, and there are no forks.
  - README.md:286-290 says "everything else in this repository … [is] free software … GPL". Footage the
    owner holds no licence to cannot be offered under the GPL.
- `main`'s history is clean: its largest blob is a 194 KB screenshot.

**Deployed site**

Headers (`curl -sI https://mselin.github.io/horse/`):

- Sent: `HTTP/2 200`, `server: GitHub.com`, `content-type: text/html; charset=utf-8`,
  `access-control-allow-origin: *`, `cache-control: max-age=600`, plus Fastly/Varnish headers.
- Not sent: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options`,
  `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`.
- The session proxy does pass HSTS through: `pypi.org` showed `strict-transport-security: max-age=31536000;
  includeSubDomains; preload`. So the missing headers are real.
- `github.io` is **not** on Chromium's HSTS preload list. `github.com` is, with `include_subdomains`, but
  that does not cover `github.io`.
- JS is served as `application/javascript`. `/horse` without the slash returns 301 to `/horse/`.

Reproducibility:

- Building `git archive origin/main` with `npm ci --ignore-scripts && npm run build` gives sha256-identical
  `index.html`, `main-ByeMN4PV.js`, `horse.worker-8CzAFvK7.js`, `main-Cz2XqNr-.css`, `LICENSE.txt` and
  `THIRD_PARTY_NOTICES.txt` to the live files.

Runtime requests:

- No external host is loaded at runtime. The only absolute URLs in the bundle are the GitHub repo link and
  the XHTML namespace.
- The single `fetch(` is Vite's same-origin modulepreload polyfill.
- Two workers are created:
  - A `blob:` probe in src/support.js:87-94 (`moduleWorkers()`).
  - The same-origin module worker at src/horse/Horse.js:33.

Inline content:

- index.html has two inline scripts:
  - The classic error handler, hash `'sha256-MtFC/66xy6W7eMWCCCD3RNKkvq+0qRQ1cJOfHnBPfiU='`.
  - The `nomodule` notice, hash `'sha256-eHCZhwxWMXdthGYuqXAFNE/U1i66W8FUb/RqpX80OaQ='`.
  - The hashes are identical in source and dist.
- lil-gui injects a `<style>` element (node_modules/lil-gui/dist/lil-gui.esm.js:1752-1754). Its CSS embeds
  the icon font as a `data:` URL.

CSP experiments (headless Chromium with SwiftShader, built site, `securitypolicyviolation` listener):

- **Policy A** (below) gives 0 violations. The canter renders, and the stats overlay and GUI are styled.
  The no-WebGL2 path also gives 0 violations.
- Without `blob:` in `worker-src`, the module-worker probe is blocked and logs a console error.
- `style-src 'self'` alone blocks lil-gui's `<style>`, so the GUI is unstyled. Two fixes each give 0
  violations:
  - Adding `'sha256-GPcb46aMt2quOKjO/TznNglFr90UKJODxvEItdr5GMg='`.
  - `injectStyles: false` plus a CSS import (`import '../node_modules/lil-gui/dist/lil-gui.css'`; the
    package `exports` block the bare path).
- `element.style.x = …` assignments are never blocked, as MDN says.

### Ranked proposals

Each proposal can land as its own PR. Appendix A shows the complete target `ci.yml` with proposals 2, 7, 8,
10 and 12 applied. It and the Scorecard workflow were linted in scratch with actionlint 1.7.12 and zizmor
1.33.1 (auditor persona): 0 findings.

---

#### 1. Take the `video-snippets` footage out of the public repository

- **Impact:** High (legal and licence). **Effort:** S. **Risk to CI/site:** none. Nothing on `main` uses the
  clips; only measurements went to docs/VIDEO-REFERENCE.md.

**Current state**

- The branch is public, with 22 clips and about 166 MB.
  - 18 are cut from a commercial documentary (YouTube `lgV1CB8Zhf4`).
  - 4 are stock clips (YouTube `UR_3cgjCnBA`).
- The branch is almost all of the repo's 162 MB.
- YouTube's terms forbid downloading or redistributing content without permission from YouTube or the
  rights holder (search summary).
- Hosting the clips publicly is redistribution, whatever the research purpose. The README's licence
  statement (README.md:286-290) contradicts it.
- The owner was told once before (docs/HANDOVER.md:34). This is the one finding that can become a DMCA
  takedown against the whole repository.

**Exact change** (owner, on their own machine; only after the motion research no longer needs the clips)

```sh
# 1. keep a private copy
git clone --branch video-snippets --single-branch https://github.com/mselin/horse.git horse-footage
#    (optional) into a PRIVATE repository instead of only local disk:
#    gh repo create horse-footage --private --source horse-footage --push
# 2. delete the public branch (the ruleset protects only main, so this is allowed)
git push origin --delete video-snippets
# 3. ask GitHub Support to purge cached views of commits 4a58b5e, 2c19ab4, b7baeae.
#    No forks and no PR refs hold them, so after that and GC nothing serves them.
```

- Then update docs/VIDEO-REFERENCE.md:11, docs/MOTION-NOTES.md:88 and docs/HANDOVER.md:34 to say the clips
  are kept privately.
- Add `*.webm` and `*.mp4` to `.gitignore` so footage cannot come back by accident.
- Remove the AI-generated green-screen clips too. Their licence is unknown.

**How to verify**

- `git ls-remote origin | grep video-snippets` prints nothing.
- After Support's cleanup, `gh api repos/mselin/horse/commits/4a58b5e8b2b1cbb61437cbc8c90e8391c398e0be`
  returns 404/422.
- `gh api repos/mselin/horse --jq .size` drops to about 1–3 MB once GitHub collects garbage.

**Sources**

- GitHub Docs, "Removing sensitive data from a repository", lines 50-54 and 62: unreachable commits stay
  reachable "via their SHA-1 hashes in cached views", and Support can remove them. Read from github/docs at
  63ea6df.
  https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository
- YouTube Terms of Service (search summary): https://www.youtube.com/t/terms

---

#### 2. Publish with least privilege: deploy the tested `dist/`, nothing else in the token-holding job

- **Impact:** High (supply chain). **Effort:** S.
- **Risk:** low to medium. The deploy path changes; the first push to `main` after merging is the real test.
  A revert is one PR.

**Current state**

- The `pages` job (ci.yml:69-114) holds `pages: write` + `id-token: write` and runs `npm ci && npm run build`
  (ci.yml:92-93). A compromised dev dependency (vite, rolldown, playwright and 45 others) could therefore
  replace the published site from inside a legitimate `main` run.
- It publishes a second build, not the bytes the smoke test checked.
- Concurrency (ci.yml:12-14) cancels in-progress `main` runs, deploys included.
- Retry scaffolding takes 18 lines (ci.yml:97-114). It is needed because upload and deploy run in the same
  job and the artifact list lags.

**Exact change**

- In `build`, after `npm run test:smoke`, upload `dist/` on `main` only.
- Reduce `pages` to a deploy-only job, as GitHub's starter workflow does with separate build and deploy jobs.
- Make cancelling conditional on PRs.

```yaml
concurrency:
  group: ci-${{ github.ref }}
  # A new push to a pull request cancels the run for the old commit. On main the
  # runs queue instead, so a deploy is never cut off half way.
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
# ... in jobs.build.steps, last:
      # The exact files the smoke test just loaded are the ones that get published.
      - name: Hand the site to Pages
        if: github.ref == 'refs/heads/main' && github.event_name != 'pull_request'
        uses: actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9 # v5.0.0
        with:
          path: dist
# ... and the publish job becomes:
  # Publishing only: no checkout, no npm, so no dependency code ever runs where
  # a Pages deploy token can be minted.
  pages:
    name: Publish the horse
    if: github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')
    needs: [ok]
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      pages: write # deploy-pages publishes the site
      id-token: write # deploy-pages proves to Pages which run it is
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url }}
    steps:
      - id: deploy
        uses: actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346 # v5.0.1
```

- `deploy-pages` lists artifacts through the runtime (twirp) client, not `GITHUB_TOKEN`
  (deploy-pages v5.0.1 `src/internal/api-client.js:71`). So `actions: read` and `contents: read` are not
  needed.
- With the upload in an earlier, finished job, the artifact-list lag that the retries work around should not
  occur. Re-add one `continue-on-error` retry only if it ever does.
- The permission comments also clear zizmor's `undocumented-permissions` finding.

**How to verify**

- actionlint and zizmor on Appendix A: 0 findings (done in scratch).
- After merging:
  - The `main` run shows "Hand the site to Pages" in `build`, and `pages` has no checkout or npm steps.
  - `curl -s https://mselin.github.io/horse/assets/<main js> | sha256sum` equals the `dist/` hash in the
    run log.
- Push two commits to `main` within a minute: the second run waits instead of cancelling the first deploy.

**Sources**

- GitHub Docs, "Using custom workflows with GitHub Pages", lines 50-52 and 82-124 (separate build and
  deploy jobs, environment `github-pages`).
  https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages
- actions/starter-workflows `pages/static.yml` at e3c451d (`concurrency: group: "pages"`,
  `cancel-in-progress: false`): https://github.com/actions/starter-workflows/blob/main/pages/static.yml
- actions/deploy-pages README at v5.0.1 (minimum permissions `pages: write` and `id-token: write`; the
  upload may be "in the same job or a separate job"): https://github.com/actions/deploy-pages
- GitHub Docs, "Control the concurrency of workflows and jobs":
  https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency

---

#### 3. Dependabot: turn on alerts and security updates, and watch npm (with a cooldown)

- **Impact:** High. **Effort:** S.
- **Risk:** low. It only opens PRs, and CI plus the smoke test gate them. Expect about 1–3 PRs a month.

**Current state**

- .github/dependabot.yml:4-10 covers only `github-actions`.
- Dependabot alerts and security updates are disabled at the repository level.
- Nobody is told that playwright 1.65.1 and vite 8.4.0 are out, or about any future advisory against
  three/vite/rolldown.
- zizmor reports `dependabot-cooldown` (medium). GitHub now applies a 3-day default cooldown to version
  updates even when none is configured (docs, feature flag `dependabot-cooldown-default-days`, `fpt: '*'`).
  An explicit 7 days is clearer and quiets the audit.

**Exact change**

Settings → Advanced Security: enable **Dependabot alerts** and **Dependabot security updates**. Or:

```sh
gh api -X PUT repos/mselin/horse/vulnerability-alerts
gh api -X PUT repos/mselin/horse/automated-security-fixes
```

and `.github/dependabot.yml`:

```yaml
version: 2
updates:
  # Keeps the pinned action commits in the workflows up to date.
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: monthly
    cooldown:
      default-days: 7
    groups:
      actions:
        patterns: ["*"]

  # three, lil-gui, vite and playwright: one pull request a month for the
  # minor and patch versions, separate ones for each major version.
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: monthly
    cooldown:
      default-days: 7
      semver-major-days: 14
    groups:
      npm-minor-and-patch:
        update-types: [minor, patch]
```

- Cooldown applies only to version updates. Security updates still arrive at once (docs).
- Note for three.js: its minor versions (0.187 → 0.188) are breaking in practice. The smoke and motion tests
  are the guard. The owner may prefer an `ignore` on `three` `version-update:semver-minor` and to upgrade
  three by hand.

**Renovate vs Dependabot:** stay with Dependabot.

- It is built in, needs no third-party app with write access, already runs for Actions, and now has
  cooldowns.
- Renovate's extras, such as `minimumReleaseAge` (the same idea), lock-file maintenance and a dependency
  dashboard, do not pay for themselves with 4 direct dependencies.

**How to verify**

- `gh api repos/mselin/horse/vulnerability-alerts -i | head -1` gives `204`.
- `gh api repos/mselin/horse --jq .security_and_analysis.dependabot_security_updates.status` gives `enabled`.
- Insights → Dependency graph → Dependabot shows an npm job.
- Expect a grouped PR "npm-minor-and-patch" (vite 8.4.0 and playwright 1.65.1) whose CI passes.

**Sources**

- GitHub Docs, Dependabot options reference, `cooldown`. Read from github/docs at 63ea6df.
  https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown-
- zizmor audit docs: https://docs.zizmor.sh/audits/#dependabot-cooldown
- Renovate, "Minimum Release Age" (renovatebot/renovate docs at 7304f62):
  https://docs.renovatebot.com/key-concepts/minimum-release-age/

---

#### 4. Make the ruleset mean what the README says

- **Impact:** Medium–High. **Effort:** S.
- **Risk:** low. Merging through PRs with green checks keeps working. A direct push by an admin, or an agent
  using the owner's token, is refused, which is the point.

**Current state**

- The ruleset is described above, and README.md:270-272 makes its claim. `bypass_mode: "always"` for admins
  means a direct push to `main`, or a merge with red checks, by the owner or by any session or token acting
  as the owner, is accepted silently. "Never push to main / never merge on red" is today enforced only by
  agent discipline (CLAUDE.md in mselin.github.io; the same practice is in docs/HANDOVER.md).
- The repo and ruleset also allow squash and rebase merges, while the established practice is merge commits
  only.
- "Build and browser smoke test" is required alongside "All checks passed", which defeats the design in
  ci.yml:54-55. Renaming that job would block every merge.
- All 72 commits on `main` are verified, so requiring signatures costs nothing today for PR merges made on
  GitHub.

**Exact change** (owner, admin only). Save as `ruleset.json`, then run
`gh api -X PUT repos/mselin/horse/rulesets/27807252 --input ruleset.json`:

```json
{
  "name": "Default",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": [],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "required_signatures" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0, "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false, "require_last_push_approval": false,
        "required_review_thread_resolution": false, "allowed_merge_methods": ["merge"] } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ { "context": "All checks passed", "integration_id": 15368 } ] } }
  ]
}
```

- Then run `gh api -X PATCH repos/mselin/horse -F allow_squash_merge=false -F allow_rebase_merge=false`.
- Middle ground if an emergency path is wanted: keep the admin actor with `"bypass_mode": "pull_request"`.
  Bypass is then possible only by merging a PR, never by a direct push.
- `allow_auto_merge: true` is already on. It is the platform way to "merge when green":
  `gh pr merge --auto --merge <n>`.
- Fix README.md:270-272 so it matches the ruleset.

**How to verify**

- `gh api repos/mselin/horse/rulesets/27807252 --jq '.bypass_actors, .current_user_can_bypass, [.rules[].type]'`
  gives `[]`, `"never"` and a list that includes `required_signatures`.
- `git push origin HEAD:main` from a scratch clone is rejected with "Repository rule violations".
- A normal PR still merges once "All checks passed" is green.

**Sources**

- GitHub Docs, "Available rules for rulesets", "Require signed commits" (lines 86-106). Read from
  github/docs at 63ea6df.
  https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets
- Ruleset JSON from `gh api repos/mselin/horse/rulesets/27807252`.

---

#### 5. Turn on CodeQL default setup (JavaScript/TypeScript and Actions)

- **Impact:** Medium. **Effort:** S (settings only).
- **Risk:** none to the site. It runs as its own check and is not required unless you add it to the ruleset.

**Current state**

- `gh api repos/mselin/horse/code-scanning/default-setup` gives `state: not-configured`, with languages
  `actions` and `javascript-typescript` detected. Free for public repositories.
- The `actions` language also catches workflow injection patterns, covering part of what zizmor covers.

**Exact change**

- Settings → Advanced Security → Code scanning → CodeQL analysis → **Set up → Default**. Or:

  ```sh
  gh api -X PATCH repos/mselin/horse/code-scanning/default-setup -f state=configured -f query_suite=default
  ```

- Optional later: add a ruleset rule "Require code scanning results" (CodeQL, high or higher).

**How to verify**

- Security → Code scanning lists a CodeQL analysis for `main`.
- The default-setup GET gives `configured`.
- A PR shows the "CodeQL" check.

**Sources**

- GitHub Docs, "Edit default setup":
  https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/manage-your-configuration/edit-default-setup
- GitHub Docs, "Default setup is enabled": only CodeQL-made SARIF is refused, so proposal 13's Scorecard
  SARIF still uploads.
  https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/troubleshoot-sarif-uploads/default-setup-enabled

---

#### 6. Add a Content-Security-Policy and referrer policy as `<meta>`, generated at build time

**Status:** done in `csp-hygiene`, with option (a) below (strict `style-src 'self'`, lil-gui's stylesheet
`@import`ed at the top of `src/style.css`) and the CSS budget at 6,000 B. The smoke test asserts the policy
and reports every `securitypolicyviolation`; it fails without `blob:` and when an inline script changes after
hashing (both checked).

- **Impact:** Medium (defence in depth: today there is no injection sink fed by untrusted input). **Effort:** S.
- **Risk:** low. A wrong policy breaks the page, but the smoke test catches it. I checked this: removing
  `blob:` makes `npm run test:smoke` fail with three `console.error: Creating a worker from 'blob:…' violates
  … "worker-src 'self'"` lines, exit 1.

**Current state**

- No CSP, Referrer-Policy, Permissions-Policy, X-Content-Type-Options or HSTS is served. Pages cannot send
  custom headers (search summary).
- So only what `<meta>` can carry is available. The CSP `<meta>` cannot carry `frame-ancestors`, `sandbox`,
  `report-uri` or report-only (MDN).

**Exact change** (in `vite.config.js`; build only, so `npm run dev` with HMR is untouched)

```js
import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';

// Content-Security-Policy for the built page. GitHub Pages cannot send
// headers, so it goes in a <meta> (no frame-ancestors, report-uri or sandbox
// there). The inline scripts in index.html are allowed by their hashes,
// worked out here so an edit to them cannot silently break the page.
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
        const policy = [
          "default-src 'none'",
          `script-src 'self' ${hashes.join(' ')}`,
          "style-src 'self' 'unsafe-inline'", // lil-gui injects its own <style>
          "worker-src 'self' blob:", // src/support.js probes module workers with a blob: URL
          "connect-src 'self'",
          "img-src 'self' data: blob:",
          "font-src 'self' data:", // lil-gui's icon font is a data: URL
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ');
        const charset = '<meta charset="utf-8" />';
        if (!html.includes(charset)) throw new Error('csp-meta: <meta charset="utf-8" /> not found in index.html');
        return html.replace(
          charset,
          `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />` +
            `\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`,
        );
      },
    },
  };
}
// and in defineConfig: plugins: [cspMeta()],
```

- **Stricter styles (optional second step):** swap `'unsafe-inline'` for lil-gui's stylesheet.
  - Option (a): `new GUI({ title: 'Horse', injectStyles: false })` at src/main.js:415, plus
    `import '../node_modules/lil-gui/dist/lil-gui.css'` in src/main.js, then `style-src 'self'`. Tested: 0
    violations.
  - Option (b): add `'sha256-GPcb46aMt2quOKjO/TznNglFr90UKJODxvEItdr5GMg='`. This breaks loudly (smoke test
    console error) on every lil-gui upgrade, so (a) is better.
- **Not recommended:**
  - Trusted Types (`require-trusted-types-for 'script'`): lil-gui and src/stats.js:44,123 use `innerHTML`.
  - `upgrade-insecure-requests`: no http: URLs exist.
- **What stays out of reach on Pages:**
  - `frame-ancestors` and X-Frame-Options: clickjacking. The page has no state-changing actions, so the risk
    is low.
  - Permissions-Policy: header only. The page asks for no powerful features.
  - X-Content-Type-Options: Pages already sends correct MIME types.
  - HSTS: not sent, and `github.io` is not preloaded. Only a custom domain behind a header-capable CDN would
    fix it, which is out of scope.
- **Referrer:** browsers already default to `strict-origin-when-cross-origin` (MDN). The meta makes that
  explicit. The only outbound link is to GitHub.

**How to verify** (done in scratch)

- `npm run build` puts exactly the hashes above into `dist/index.html`.
- `node tests/smoke.mjs` on that build: "smoke test passed" in 34 s, with no-WebGL2, computer and phone
  passes all clean.
- In a browser, DevTools → Console shows no "Refused to …" lines, and `?stats` shows the overlay.

**Sources**

- MDN, CSP guide ("this option does not support all CSP features"):
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
- MDN, `frame-ancestors` ("not supported in the `<meta>` element"):
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors
- MDN, `style-src` (properties set directly on `element.style` are not blocked):
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/style-src
- MDN, `worker-src`:
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/worker-src
- MDN, Referrer-Policy (default `strict-origin-when-cross-origin`):
  https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy
- All MDN pages read from mdn/content at 941d092.
- GitHub Community discussion #54257, "HTTP Headers (e.g. Content-Security-Policy) on Pages" (search
  summary): https://github.com/orgs/community/discussions/54257
- Chromium HSTS preload list (fetched; `github.com` present, `github.io` absent):
  https://raw.githubusercontent.com/chromium/chromium/main/net/http/transport_security_state_static.json

---

#### 7. Harden installs: `npm ci --ignore-scripts`, `npm audit signatures`, and html-validate in the lockfile

- **Impact:** Medium. **Effort:** S. **Risk:** low (verified).

**Current state**

- `npm ci` runs lifecycle scripts (ci.yml:44, 92). The only script in the tree is fsevents (macOS), so
  nothing here needs them. They are pure attack surface for a future compromised package.
- No signature or provenance check runs.
- html-validate's dependency tree floats (ci.yml:29).

**Exact change**

- `npm install -D --save-exact html-validate@11.21.1`. This adds 13 lock entries; `npm audit` still shows 0.
- In `site`: setup-node with `cache: npm`, then

  ```yaml
      - run: npm ci --ignore-scripts
      - name: Validate HTML
        run: git ls-files -z '*.html' | xargs -0 npx --no-install html-validate
      - name: Check npm registry signatures and provenance
        run: npm audit signatures
  ```

- In `build`: `npm ci --ignore-scripts`. `npx playwright install --with-deps chromium` is an explicit step
  already, so it is unaffected.

**How to verify** (scratch)

- On a clean `git archive origin/main`: `npm ci --ignore-scripts`, then `npm run test:motion`,
  `npm run build` and `node tests/smoke.mjs` all pass. The build is byte-identical to the live site.
- `npx --no-install html-validate index.html preview.html` exits 0.
- `npm audit signatures` must be checked in CI. Here the Sigstore TUF CDN is blocked by the session proxy.
- Expected CI output: "audited N packages … verified registry signatures … verified attestations".

**Sources**

- npm docs for `npm ci --ignore-scripts` and `npm audit signatures`: from npm's CLI help (`npm help audit`),
  not fetched online.
- Registry `dist.signatures` and `dist.attestations` fields checked by hand with curl (see Verification).

---

#### 8. A bundle-size budget in CI

- **Impact:** Medium (catches accidental growth of the 789 kB main chunk, which phones pay for).
- **Effort:** S. **Risk:** low. A deliberate growth means raising the number in the same PR.

**Current state**

- Main chunk: 789,088 B raw, 211.1 kB gzip. Worker: 14.5 kB gzip. CSS: 1.8 kB gzip.
- Vite already warns "Some chunks are larger than 500 kB", and nobody acts on the warning.

**Exact change**

New `tools/size-check.mjs`, next to `tools/motion-check.mjs`:

```js
// SPDX-License-Identifier: GPL-3.0-or-later
// Bundle size budget for the built site: fails if the JavaScript and CSS in
// dist/assets grow past the budget (gzip, as a browser downloads them).
// Raise the budget on purpose, in the same pull request that needs it.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET = { js: 240_000, css: 4_000 }; // bytes, gzip; today about 225.6 kB and 1.8 kB
const dir = 'dist/assets';
const total = { js: 0, css: 0 };
for (const f of readdirSync(dir)) {
  const kind = f.endsWith('.js') ? 'js' : f.endsWith('.css') ? 'css' : null;
  if (!kind) continue;
  const gz = gzipSync(readFileSync(`${dir}/${f}`)).length;
  total[kind] += gz;
  console.log(`${f}: ${(gz / 1000).toFixed(1)} kB gzip`);
}
let over = false;
for (const k of Object.keys(BUDGET)) {
  const ok = total[k] <= BUDGET[k];
  over ||= !ok;
  console.log(`${k}: ${(total[k] / 1000).toFixed(1)} kB of ${(BUDGET[k] / 1000).toFixed(1)} kB ${ok ? 'ok' : 'OVER BUDGET'}`);
}
if (over) process.exit(1);
```

- Add `"test:size": "node tools/size-check.mjs"` to package.json scripts.
- Add `- run: npm run test:size` after `npm run build` in `build`.

**Lighthouse CI: not recommended here.**

- In CI the page runs on software WebGL, so performance scores would measure SwiftShader, not the app.
- The size budget covers the part that is meaningful.

**How to verify**

- Done in scratch on the live build: `js: 225.6 kB of 240.0 kB ok`, `css: 1.8 kB of 4.0 kB ok`, exit 0.
- Temporarily set `js: 200_000`: it exits 1 with `OVER BUDGET`.

---

#### 9. SECURITY.md and private vulnerability reporting

- **Impact:** Low–Medium. **Effort:** S. **Risk:** none.

**Current state**

- Private vulnerability reporting is `{"enabled":false}`.
- There is no SECURITY.md, and the community profile is at 42%.
- A finder today has only public issues.

**Exact change**

- Settings → Advanced Security → **Private vulnerability reporting → Enable**. Or
  `gh api -X PUT repos/mselin/horse/private-vulnerability-reporting`.
- Then `SECURITY.md`:

  ```markdown
  # Security

  The horse is a static page served by GitHub Pages at https://mselin.github.io/horse/; only the latest
  `main` is supported. Please report a vulnerability privately through this repository's
  **Security → Report a vulnerability**, not in a public issue. Expect a first answer within a week.
  ```

**How to verify**

- `gh api repos/mselin/horse/private-vulnerability-reporting` gives `{"enabled":true}`.
- The Security tab shows "Report a vulnerability".
- `gh api repos/mselin/horse/contents/SECURITY.md --jq .path` prints `SECURITY.md` (the community profile
  API lists no SECURITY.md field, so it cannot be checked there).

**Source**

- GitHub Docs, "Configuring private vulnerability reporting for a repository":
  https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository

---

#### 10. Pin the Node version in one place, and move off Node 22 before it ends

- **Impact:** Low–Medium. **Effort:** S.
- **Risk:** low. CI on the PR proves the new version. Not verified here, because only Node 22.23.5 is
  installed.

**Current state**

- Three hard-coded `node-version: 22` (ci.yml:27, 41, 89).
- No `.nvmrc` and no `engines`.
- Node 22 ends on 2027-04-30.

**Exact change**

- Add `.nvmrc` containing `24`.
- In package.json add `"engines": { "node": ">=22.12" }`, which is vite's floor.
- In each setup-node use `node-version-file: .nvmrc` instead of `node-version: 22`.
- Node 26 (Active LTS) is the next step once the toolchain is known to be fine on it.

**How to verify**

- The CI log shows "Resolved .nvmrc … 24.x".
- `npm ci` warns if a local Node is below 22.12.

**Source**

- nodejs/Release `schedule.json` at 6065a83: https://github.com/nodejs/Release/blob/main/schedule.json

---

#### 11. Visual regression: keep a screenshot of every run first, then compare

**Status:** step 1 done in `smoke-screenshots`. The files go to a `smoke-screenshots/` directory, not the
repository root: `1-no-webgl2.png`, `2-computer.png`, `3-phone.png`, and `<pass>-failed.png` from a pass
that throws. They are taken with `animations: 'disabled'`, because otherwise the computer frame catches the
loader's 0.8 s fade-out over the horse. A failed screenshot is logged, not a failed test. The upload step
has `overwrite: true`, so re-running the job does not fail on the artifact name.

Step 2 done in `screenshot-baselines`, without a new dependency: `tests/baseline.mjs` reads and writes PNG
with `node:zlib`, averages 4×4 pixel blocks (phone 8×8), and compares with `tests/baselines/2-computer.png`
(160×90) and `3-phone.png` (135×275). The HUD, panel and touch controls are hidden for that frame (by
`el.style`, which the CSP allows), since their text depends on the machine's fonts; the no-WebGL 2 page,
only text, has no baseline. Limits: mean difference ≤ 2 of 255, ≤ 2 % of cells over 8, ≤ 0.5 % over 24.
Between local runs the computer frame has 0.3 % of cells over 8 and 0.1 % over 24 (film grain, an ear
flick, grass in the wind), mean 0.5; the phone frame about none. A chestnut coat 12 levels lighter (a
deliberate change) put 7.8 % of the computer frame's cells and 6.8 % of the phone frame's over 8, and the
test failed. A frame that fails leaves `<name>-candidate.png` and `<name>-diff.png` in
`smoke-screenshots/` and prints the candidate as base64 to the log; `tools/baselines-from-log.mjs` turns a
CI log back into baselines, so they come from the CI image, as asked below. `UPDATE_BASELINES=1` writes them
from a local run.

- **Impact:** Medium. A broken material or lighting change currently passes CI if no console error
  appears.
- **Effort:** M.
- **Risk:** medium (flaky). SwiftShader output shifts with Chromium versions, so every Playwright bump needs
  new baselines.

**Current state**

- tests/smoke.mjs renders one deterministic frame (`?freeze&still&shot=0&cam=cinematic`) but never looks at
  it.

**Exact change, step 1 (S)**

- In smoke.mjs, after `__stillDone`, save `await page.screenshot({ path: 'smoke-computer.png' })` and the
  same for the phone.
- In ci.yml, upload them on every run:

  ```yaml
      - if: always()
        uses: actions/upload-artifact@<sha> # pin like the others
        with: { name: smoke-screenshots, path: '*.png', retention-days: 14 }
  ```

- Reviewers can then see the frame in every PR.

**Step 2 (M)**

- Commit baselines and compare with a tolerance. Use `pixelmatch` in smoke.mjs, or move to
  `@playwright/test` with `expect(page).toHaveScreenshot({ maxDiffPixelRatio: 0.01 })`.
- Generate the baselines on the CI image itself, not locally.

**How to verify**

- The artifact appears on a PR run.
- For step 2, a deliberate colour change in a PR fails the check, and an unchanged PR passes 5 runs in a row.

**Source**

- Playwright docs, "Visual comparisons" ("Browser rendering can vary based on the host OS, version, …
  headless mode"). From microsoft/playwright at f1b8838: https://playwright.dev/docs/test-snapshots

---

#### 12. Signed build provenance for the published files

- **Impact:** Low. It is useful because the build is already reproducible: anyone can tie a served file to
  the workflow run and commit.
- **Effort:** S.
- **Risk:** low. This is a separate job that runs only GitHub's own actions and does not gate the deploy.

**Exact change** (Appendix A, job `provenance`)

```yaml
  # Signed SLSA build provenance for every published file, checkable with
  # `gh attestation verify <file> -R mselin/horse`.
  provenance:
    name: Attest the published files
    if: github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')
    needs: [ok]
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      id-token: write # Sigstore signing certificate
      attestations: write # store the attestation
      artifact-metadata: write # artifact storage record
    steps:
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: github-pages
          path: pages
      - run: mkdir site && tar -xf pages/artifact.tar -C site
      - uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2
        with:
          subject-path: 'site/**'
```

- This gives SLSA v1.0 Build Level 2.
- `actions/attest` v4 is the current action; `attest-build-provenance` v4 is "simply a wrapper" around it.
- Free for public repositories.
- `artifact-metadata: write` is accepted by actionlint 1.7.12.

**How to verify**

```sh
curl -sO https://mselin.github.io/horse/assets/<main js>
gh attestation verify <main js> -R mselin/horse
```

This prints "Verification succeeded" and the workflow path.

**Sources**

- GitHub Docs, "Artifact attestations" (Build Level 2), and "Use artifact attestations":
  https://docs.github.com/en/actions/concepts/security/artifact-attestations
- actions/attest README (inputs; up to 1024 subjects; globs): https://github.com/actions/attest
- actions/attest-build-provenance README at 9d57eef: https://github.com/actions/attest-build-provenance

---

#### 13. OpenSSF Scorecard

- **Impact:** Low. Mostly an outside check that keeps proposals 2–5 from regressing, plus a public badge.
- **Effort:** S. **Risk:** none. It is a separate workflow and not a required check.

**Exact change**: `.github/workflows/scorecard.yml`

```yaml
name: Scorecard

on:
  push:
    branches: [main]
  schedule:
    - cron: '17 4 * * 1'
  workflow_dispatch:

permissions: {}

concurrency:
  group: scorecard-${{ github.ref }}
  cancel-in-progress: true

jobs:
  analysis:
    name: OpenSSF Scorecard
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      security-events: write # upload the results to code scanning
      id-token: write # publish_results: sign the results for the public API and badge
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: ossf/scorecard-action@23f22cd43608bae7a1f1fa2603d7314dee9538a5 # v2.6.0
        with:
          results_file: results.sarif
          results_format: sarif
          publish_results: true
      - uses: github/codeql-action/upload-sarif@915412ff23e8b7659517e607487dbeae018f2934 # v4.39.5
        with:
          sarif_file: results.sarif
```

- This keeps to Scorecard's workflow restrictions for `publish_results`:
  - no workflow-level env, defaults or write permissions;
  - only approved actions in the job;
  - `id-token` only in this job.
- The upstream example also sets top-level `cache-mode: none` (a key GitHub added in September 2026, per the scorecard-action README, "Workflow Linters").
  actionlint 1.7.12 does not know that key yet, so it is left out here.

**How to verify**

- Security → Code scanning shows "Scorecard" results.
- `curl -s https://api.scorecard.dev/projects/github.com/mselin/horse | jq .score` returns a number after the
  first run.

**Source**

- ossf/scorecard-action README at df56f2d ("Workflow Restrictions"): https://github.com/ossf/scorecard-action

---

#### 14. Small hygiene items (one PR)

**Status:** the licence, the required-check comment and the README table were done in #21; `rolldownOptions`
(identical `dist/` by sha256) and `stats.js` without `innerHTML` in `csp-hygiene`. Deleting the stale branch
is owner action O7. Trusted Types still cannot be enforced: lil-gui itself sets `innerHTML`.

- **Impact:** Low. **Effort:** S. **Risk:** none.
- **Lockfile root licence.** Run `npm install --package-lock-only --ignore-scripts`.
  - Verified in scratch: the only change is package-lock.json:10 `"license": "MIT"` →
    `"GPL-3.0-or-later"`.
- **Stale branch.**
  - `git push origin --delete feature/procedural-horse` (7ee7067; the procedural horse has been on `main` for
    a long time).
  - Also `research-improvements` once this research round is merged.
- **Vite 8 deprecation.** In vite.config.js, rename `build.rollupOptions` → `build.rolldownOptions`.
  - Same output expected; confirm with a sha256 comparison of `dist/`.
- **Required-check comment.** Make ci.yml:54-55 true by applying proposal 4's single required check. Update
  the README CI table (README.md:263-268) for any new steps (`test:size`, signatures, provenance).
- **Releases.** There are no tags or releases. Continuous deployment already records each deploy in the
  `github-pages` environment, so tags are optional.
  - If wanted for milestones: `npm version minor --no-git-tag-version` in a PR, then after merge
    `gh release create v0.2.0 --target main --generate-notes`.
  - A hand-kept CHANGELOG is not worth it for a solo project; generated release notes are enough.
- **Hygiene in src/stats.js:44,123.** `innerHTML` gets the WebGL renderer string and a UA-derived browser
  name, so no URL input reaches it.
  - Building those cells with `textContent` would make the page ready for Trusted Types later.

### Considered and not recommended (or already good)

- **Subresource Integrity:** not needed. Every script and style is same-origin, and no CDN is used. SRI on
  same-origin files adds nothing against a compromised origin, which serves the HTML too.
- **CODEOWNERS:** a solo repository with 0 required approvals gains nothing. Revisit if collaborators join.
- **Renovate:** see proposal 3.
- **Lighthouse CI:** see proposal 8.
- **Permissions-Policy / X-Frame-Options / HSTS:** cannot be set on github.io (proposal 6).
- **Already good; keep these:**
  - SHA pinning on the latest tags, read-only default token, `persist-credentials: false`, job timeouts.
  - actionlint clean.
  - Secret scanning and push protection on.
  - Verified commits on `main`.
  - Reproducible build.
  - No runtime third-party requests.
  - A smoke test that fails on any console error, which makes it a ready-made CSP regression test.
  - LICENSE (GPL-3.0 text), plus THIRD_PARTY_NOTICES.md for three.js 0.187.0 and lil-gui 0.21.0 (MIT),
    shipped with the site as `public/LICENSE.txt` and `public/THIRD_PARTY_NOTICES.txt`.
  - Auto-merge enabled.

### Appendix A: target `.github/workflows/ci.yml` (proposals 2, 7, 8, 10, 12)

Linted in scratch with actionlint 1.7.12 + shellcheck, and zizmor 1.33.1 `--offline --persona auditor`: no
findings. It needs `.nvmrc`, `html-validate` in devDependencies and the `test:size` script to exist.

```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  # A new push to a pull request cancels the run for the old commit. On main the
  # runs queue instead, so a deploy is never cut off half way.
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  site:
    name: Site checks
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version-file: .nvmrc
          cache: npm
          cache-dependency-path: package-lock.json
      - run: npm ci --ignore-scripts
      - name: Validate HTML
        run: git ls-files -z '*.html' | xargs -0 npx --no-install html-validate
      - name: Check npm registry signatures and provenance
        run: npm audit signatures

  build:
    name: Build and browser smoke test
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version-file: .nvmrc
          cache: npm
          cache-dependency-path: package-lock.json
      - run: npm ci --ignore-scripts
      - run: npm run test:motion
      - run: npm run build
      - run: npm run test:size
      - run: npx playwright install --with-deps chromium
      - run: npm run test:smoke
      # The exact files the smoke test just loaded are the ones that get published.
      - name: Hand the site to Pages
        if: github.ref == 'refs/heads/main' && github.event_name != 'pull_request'
        uses: actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9 # v5.0.0
        with:
          path: dist

  ok:
    name: All checks passed
    if: always()
    needs: [site, build]
    runs-on: ubuntu-latest
    timeout-minutes: 2
    steps:
      - name: Fail unless every job succeeded
        if: contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') || contains(needs.*.result, 'skipped')
        run: exit 1

  # Publishing only: no checkout, no npm, so no dependency code ever runs where
  # a Pages deploy token can be minted.
  pages:
    name: Publish the horse
    if: github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')
    needs: [ok]
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      pages: write # deploy-pages publishes the site
      id-token: write # deploy-pages proves to Pages which run it is
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url }}
    steps:
      - id: deploy
        uses: actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346 # v5.0.1

  # Signed SLSA build provenance for every published file, checkable with
  # `gh attestation verify <file> -R mselin/horse`.
  provenance:
    name: Attest the published files
    if: github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')
    needs: [ok]
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      id-token: write # Sigstore signing certificate
      attestations: write # store the attestation
      artifact-metadata: write # artifact storage record
    steps:
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: github-pages
          path: pages
      - run: mkdir site && tar -xf pages/artifact.tar -C site
      - uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2
        with:
          subject-path: 'site/**'
```

Suggested order of PRs:

1. Proposal 1 (owner action, now).
2. Proposals 3, 4, 5 and 9 (settings plus dependabot.yml, under an hour together).
3. Proposals 2 and 7 (one ci.yml PR).
4. Proposal 6.
5. Proposals 8 and 10.
6. Proposals 12, 13, 11 and 14.

## Changes

None, research only. Scratch work (clean
builds, CSP variants, proposed workflows, cloned documentation) is under
`<scratch>/devops/`.

## Verification

Commands run, with their key output. Scratch paths are relative to the scratch directory above.

**npm**

- `npm audit` (repo and clean copy): `found 0 vulnerabilities`.
- `npm outdated`: `playwright 1.63.0 → 1.65.1`, `vite 8.3.8 → 8.4.0`.
- `npm audit signatures`: `Failed to download` (tuf-js 403 from the session proxy).
- `curl https://registry.npmjs.org/<pkg>/<ver>`:
  - `dist.attestations` present for vite, rolldown, playwright, playwright-core and postcss.
  - Absent for three, lil-gui and lightningcss. All of them have `dist.signatures`.

**Reproducible build**

- `git archive origin/main` (ebd099e) → `clean/`, then `npm ci --ignore-scripts`, then
  `npm run test:motion` (pass) and `npm run build`.
- sha256 of the dist files equals `curl` of the live files:
  - index.html `cb193d12…`
  - main-ByeMN4PV.js `b0fea9a0…`
  - horse.worker-8CzAFvK7.js `58640a46…`
  - main-Cz2XqNr-.css `af4b21ac…`
  - LICENSE.txt and THIRD_PARTY_NOTICES.txt also equal.

**Workflow linting**

- `actionlint -no-color` (v1.7.12, shellcheck on PATH) on .github/workflows/ci.yml: no output, exit 0.
- `zizmor --offline --persona auditor /home/user/horse` (1.33.1):
  - `warning[dependabot-cooldown]` (dependabot.yml:4)
  - `help[undocumented-permissions]` (ci.yml:77-78)
  - "2 findings … 0 high".
- Same two tools on `proposed/` (Appendix A, scorecard.yml, dependabot.yml): actionlint exit 0; zizmor
  "No findings to report".
- `git ls-remote --tags` confirms every pinned SHA is its tag, and gives SHAs for the proposed actions:
  - scorecard-action v2.6.0 `23f22cd…` (peeled)
  - codeql-action v4.39.5 `915412f…` (peeled)
  - attest v4.2.2 `1e69f48…`
  - download-artifact v8.0.2 `9000827…`

**Repository settings and history (gh api GETs)**

- `gh api repos/mselin/horse/rulesets/27807252`: as quoted in Findings (`bypass_mode: "always"`,
  `current_user_can_bypass: "always"`, two required checks, no `required_signatures`).
- `gh api repos/mselin/horse`: `security_and_analysis` shows secret scanning and push protection enabled;
  Dependabot security updates, non-provider patterns and validity checks disabled. `size: 162266`,
  `forks_count: 0`.
- `gh api …/code-scanning/default-setup`: `not-configured`.
- `gh api …/private-vulnerability-reporting`: `{"enabled":false}`.
- `gh api …/vulnerability-alerts`: 403 "disabled for this repository".
- `gh api …/community/profile`: `health_percentage: 42`.
- `gh api "repos/mselin/horse/commits?sha=main" --paginate --jq '.[].commit.verification.verified'`:
  `72 true`.
- `git ls-remote origin`: 4 branches (video-snippets at 4a58b5e), 18 `refs/pull/*/head`, none containing
  the video commits.
- `gh api …/actions/runs`: 17 push successes and 1 failure (first run); 2 of the last 15 deploys used the
  second deploy-pages try.

**Deployed site**

- `curl -sI https://mselin.github.io/horse/`: no CSP, HSTS, X-Content-Type-Options, Referrer-Policy,
  Permissions-Policy or X-Frame-Options.
- Control: `curl -sD- https://pypi.org/simple/` shows `strict-transport-security: … preload` through the
  same proxy.
- The Chromium preload JSON has `{ "name": "github.com", … "include_subdomains": true }` and no `github.io`
  entry.
- `grep` of `src/` and `dist/` for `https?://`, `fetch(`, `new Worker`, `importScripts`, `XMLHttpRequest`:
  only same-origin uses plus the GitHub link.

**CSP**

- `scripts/csp-test.mjs` (Chromium 1243, SwiftShader, `securitypolicyviolation` listener), results in
  `csp/result*.json`:
  - policy A: 0 violations
  - no `blob:`: 1 worker-src violation plus a console error
  - `style-src 'self'`: lil-gui `<style>` blocked
  - style hash: 0
  - bundled lil-gui CSS with `style-src 'self'`: 0
  - no-WebGL2 path: 0
- `clean3/` (clean copy with the proposal 6 plugin):
  - `npm run build` puts the CSP meta in with the same two script hashes.
  - `node tests/smoke.mjs` gives "smoke test passed" (real 33.7 s).
  - The same build with `blob:` removed gives three `console.error: Creating a worker from 'blob:…' violates
    … "worker-src 'self'"` lines and exit 1.

**Other proposals tested in scratch**

- `clean3/`:
  - `npm install -D --save-exact --ignore-scripts html-validate@11.21.1`: 64 lock entries (was 51), and
    `npm audit` shows 0.
  - `npx --no-install html-validate index.html preview.html`: exit 0.
- `lockfix/`: `npm install --package-lock-only --ignore-scripts` gives a one-line diff, `"license": "MIT"` →
  `"GPL-3.0-or-later"`.
- `node proposed/tools/size-check.mjs` in `clean/`: `js: 225.6 kB of 240.0 kB ok`,
  `css: 1.8 kB of 4.0 kB ok`.

**Documentation**

- docs.github.com, vite.dev, hstspreload.org and chromium.googlesource.com are blocked for this session, so
  WebFetch could not read them.
- Primary docs were read instead from shallow sparse clones of their public sources:
  - github/docs 63ea6df
  - mdn/content 941d092
  - actions/starter-workflows e3c451d
  - ossf/scorecard-action df56f2d
  - actions/attest badbb42 and actions/attest-build-provenance 9d57eef
  - actions/deploy-pages v5.0.1
  - actions/upload-pages-artifact v5.0.0
  - nodejs/Release 6065a83
  - renovatebot/renovate 7304f62
  - microsoft/playwright f1b8838
- Only the GitHub Pages headers discussion and the YouTube terms are search summaries.

## Open questions

Things only the owner (an admin) can see or decide:

1. **Video clips (proposal 1).**
   - Does any research still need them, and where should the private copy live: local disk or a private repo?
   - Will the owner contact GitHub Support for the cached-view purge after deleting the branch?
2. **Ruleset bypass (proposal 4).**
   - Remove the admin bypass completely, or keep it in `pull_request` mode as an emergency path?
   - Should sessions acting for the owner be able to bypass at all? Today this session's token reports
     `current_user_can_bypass: "always"`.
3. **Signed commits.**
   - Are the owner's local commits signed? If not, `required_signatures` would refuse PRs that contain them.
     All commits now on `main` are verified, and so are those made by sessions.
4. **Pages settings** (unreadable here, 403):
   - Is **Enforce HTTPS** on? HTTP→HTTPS could not be tested from this session.
   - Does the `github-pages` environment allow deployments from `main` only? deploy-pages says GitHub sets
     this by default. Check Settings → Environments → github-pages → Deployment branches and tags.
5. **Actions settings** (unreadable here). Recommended values:
   - Workflow permissions: "Read repository contents".
   - "Allow GitHub Actions to create and approve pull requests": off.
   - Actions policy: limited to the actions actually used (`actions/*`, `github/codeql-action/*`,
     `ossf/scorecard-action`).
   - Check also that no repository secrets or variables exist that are not needed.
6. **Secret-scanning alerts** (unreadable here). Glance at Security → Secret scanning (expected empty).
   Consider enabling validity checks and non-provider patterns; both are off.
7. **three.js upgrades.** Let Dependabot propose minor three.js versions (each can break rendering), or
   ignore them and upgrade by hand (proposal 3)?
8. **Session network.** To let future sessions read the primary pages directly and run `npm audit
   signatures` locally, allow these hosts:
   - docs.github.com
   - vite.dev
   - hstspreload.org
   - tuf-repo-cdn.sigstore.dev
