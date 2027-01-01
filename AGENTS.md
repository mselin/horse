# Notes for coding agents

Working agreements from the owner, for every agent session in this repository. Claude Code reads this file
through `CLAUDE.md`, Codex reads it directly.

Horse is a Thoroughbred sculpted, rigged, groomed and animated entirely in code, drawn in the browser with
three.js on WebGL2 and published at https://mselin.github.io/horse/. It is plain JavaScript modules built with
Vite: the page in `src/`, the checks and the mesh bake in `tools/`, the browser smoke test in `tests/`.
`README.md` says how it works, and `docs/` holds the measurements and the research behind it.

- **Merge what works, and keep improving.** Make every change on a branch and open a pull request. When all
  of its checks have passed, `tools/blast-radius` prints `low` for it (the next note) and its performance has
  been measured (Checks), merge it (a merge commit) without asking first, and go on with the next improvement
  toward the owner's goals in `docs/HANDOVER.md`. Never merge a pull request with a failing or unfinished
  check, never push to `main`, never use the admins' bypass of the ruleset, and never get round a required
  check: if something fails, fix it on the branch and wait again, or say what is wrong. A question that only
  the owner can answer goes at the end of a report and does not stop the rest of the work.
- **The owner merges high-risk changes.** Run `tools/blast-radius origin/main...HEAD` on the branch. If it
  prints `high`, the change touches a guardrail (these notes, the agents' settings and hooks, the gates'
  settings, CI, the `Makefile`, `package.json`, and under `tools/` the hooks, the gates, the guards and the
  size budget) or the oracle (`specs/`, `tests/acceptance/`); the paths are in `.blast-radius-critical`. Keep
  such a change in a pull request of its own, wait for its checks, say that it is ready, and leave the merge
  itself to the owner.
- **Checks.** `make check-fast` takes seconds and needs no network: the syntax of every module, the gait
  check, the adaptive-resolution check, the acceptance tests and the gates. A hook runs it before a session
  stops. `make test` adds the two free-roaming runs. Run it after a change to how the horse moves.
  `make check-full` adds the HTML validator, shellcheck, the tests of the hooks and tools, and the build with
  its size budget. `make smoke` loads the built page in a browser and compares its frames with
  `tests/baselines/`: CI runs it on every pull request, and the baselines are rendered there, so a frame can
  differ on another machine. `README.md` says how a change that alters the look on purpose brings new
  baselines with it. `node_modules` has to be there first: `npm ci --ignore-scripts`.
- **Performance.** `make perf` steps the built page frame by frame and fails when a frame has more draw
  calls or triangles, or the script takes more time, than the budget in `tools/perf-check.mjs`. CI runs it on
  every pull request. For a change to what is drawn or simulated, also run it with `--against` a build of
  `main` and put the figures in the pull request. A limit there moves only with its measurement in
  `docs/research/render-perf.md`, in the commit that moves it. The check draws in software: say that a real
  device's frame times are unmeasured, and never state one that was not measured.
- **Gates.** A change to the JavaScript in `src/`, `tools/` or `tests/` may not add duplicated code, unused
  code or a new function over the complexity limit. Search for an existing helper before writing one: a file
  named for helpers or utilities goes in a directory listed in `.gates/helper-dirs`. `make check-fast` runs
  the gates whose analyzer is installed (`make gates-tools` installs them), and CI runs them all. A gate
  judges the change, not what was there before it: the functions that were already over the limit pass, and
  so does one of them that grows. Do not grow one because the gate lets it through. A suppression comment,
  `// fallow-ignore-next-line` for one, needs the owner's approval in `.gates/suppressions-approved`.
- **Specs.** Work that needs one has `specs/<id>/spec.md` with numbered acceptance criteria. The tests in
  `tests/acceptance/` are the oracle for a spec: they merge first, in a pull request of their own, and the
  implementation does not change them. The three jobs have a role each: `test-author`, `implementer` and
  `reviewer`, in `.claude/agents/`.
- **The page has a size budget.** `tools/size-check.mjs` holds it, and `make check-full` and CI fail a build
  over it. Raising it is the owner's call. A JavaScript comment costs nothing: the build strips it. A comment
  inside a shader string is part of the string and ships with the page.
- **Reference footage stays out of `main`.** The clips are third-party material on the `video-snippets`
  branch. Only what was measured from them goes into `docs/VIDEO-REFERENCE.md`. The green-screen clips are
  generated video: never measure from them.
- **Long tasks hand over through the repository.** `docs/HANDOVER-PROTOCOL.md` says how, and
  `docs/HANDOVER.md` holds the current state, under the owner's standing agreement and goals.
- Before editing a module in `src/`, `tools/` or `tests/`, read `.claude/rules/source-style.md`; before
  editing a test or one of the checks in `tools/`, read `.claude/rules/tests.md`. Claude Code loads these by
  itself; other agents follow this line.
