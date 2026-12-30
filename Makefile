# The one place this repository's checks are ordered. The agents' hooks in tools/hooks run these
# targets in a session, and CI runs the same commands again, so a session and CI agree. The
# commands themselves are the npm scripts in package.json and the tools they name.
#
#   make check-fast            seconds, no network: what a session has to pass before it stops.
#                              The syntax of every module, the acceptance tests, the gait and
#                              adaptive-resolution checks, then the gates
#   make check-full            check-fast, then every motion check, the HTML validator, shellcheck,
#                              the tests of the hooks and tools, the build with its size budget, and
#                              every gate. CI runs these and, besides, the browser smoke test
#   make smoke                 the browser smoke test, against the build (needs Playwright's Chromium)
#   make lint-file FILE=path   the quick check for one file, run after each edit
#   make test                  the acceptance tests, every motion check and the adaptive-resolution check
#   make gates                 the gates whose analyzer is installed (part of check-fast)
#   make gates-all             every gate; one whose analyzer is missing fails
#   make gates-tools           install the analyzers, as CI does

ANALYZERS := jscpd@5.4.4 fallow@4.0.1
ACCEPTANCE := tests/acceptance
SHELL_SCRIPTS := tools/hooks/guard-paths.sh tools/hooks/lib.sh tools/hooks/lint-changed.sh \
	tools/hooks/stop-check.sh tools/gates/run tools/gates/introduced tools/gates/lib.sh \
	tools/blast-radius tools/hotspots tools/lint-file tools/oracle-guard-ci tools/path-guard-ci \
	tools/test-kit tools/ticket

.DEFAULT_GOAL := check-fast
.PHONY: acceptance build check-fast check-full check-html check-kit check-shell check-syntax deps \
	gates-tools lint-file perf size smoke test

# The checks import three from node_modules, and nothing installs it in a session.
deps:
	@[ -d node_modules/three ] || { echo "node_modules is missing: run 'npm ci --ignore-scripts' first"; exit 1; }

check-syntax:
	git ls-files -z '*.js' '*.mjs' | xargs -0 -n1 -P4 node --check

# The acceptance tests of the specs, once there are any: Node's own test runner, no browser.
acceptance: deps
	@if ls $(ACCEPTANCE)/*.test.mjs >/dev/null 2>&1; then node --test $(ACCEPTANCE)/*.test.mjs; fi

test: deps acceptance
	npm run --silent test:motion
	npm run --silent test:adaptive

# The two free-roaming runs of test:motion take ten seconds, so they wait for `make test`.
# The gates come last: the Stop hook hands an agent the end of this output.
check-fast: deps check-syntax acceptance
	node tools/motion-check.mjs
	node tools/adaptive-check.mjs
	@tools/gates/run fast

# html-validate comes from the lockfile, with the rest of the dependencies.
check-html: deps
	git ls-files -z '*.html' | xargs -0 npx --no-install html-validate

check-shell:
	shellcheck -x $(SHELL_SCRIPTS)

# The hooks and tools against made-up hook input and throwaway repositories. Some seconds, so not in check-fast.
check-kit:
	tools/test-kit -q

build: deps
	npm run --silent build

# The size budget is read off the build. Raising it is the owner's call (tools/size-check.mjs).
size: build
	npm run --silent test:size

smoke: build
	npm run --silent test:smoke

# What a frame of the built page costs, against the budget in tools/perf-check.mjs. It draws in a
# browser without a graphics card, so it takes about three minutes and stays out of check-full.
perf: build
	npm run --silent test:perf

check-full: check-fast test check-html check-shell check-kit size gates-all

# The analyzers behind the gates, at the versions the kit was tested with. Neither has an install
# script, so none is allowed to run. Nothing installs them in a session: CI runs this, and so can
# a person.
gates-tools:
	npm install --global --ignore-scripts $(ANALYZERS)

# FILE comes from the environment, where make puts it, and not through make's own expansion.
lint-file:
	@tools/lint-file "$$FILE"

# gates, gates-all and gates-report. Included last, so that `make` alone still runs check-fast.
include tools/gates/gates.mk
