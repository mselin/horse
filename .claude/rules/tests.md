---
paths:
  - "tests/**"
  - "tools/*-check.mjs"
---

# Tests

- `tests/acceptance/` asserts behaviour stated in a spec, through public interfaces only: what a module exports and what the page does. Each test names the acceptance criterion it covers.
- An acceptance test is `tests/acceptance/<id>.test.mjs`, for Node's own test runner, with no browser and no network. `make check-fast` and `make test` run them. It drives the modules as the checks in `tools/` do: it steps the clock itself, seeds its random numbers and never sleeps.
- A criterion that only a browser can show is not for `tests/acceptance/` yet: say so, and its runner comes with the first spec that needs one. Until then the smoke test, `tests/smoke.mjs`, is the only check in a browser, and it is not part of the oracle.
- The checks in `tools/` (`motion-check`, `freeform-check`, `adaptive-check`, `perf-check`) hold their limits as numbers. A limit moves only with a reason, a measurement or a source in `docs/`, in the commit that moves it.
- The smoke test's baselines in `tests/baselines/` change only when the look was meant to change. Never write a new baseline to make a frame pass.
- What several tests share goes in `tests/support/`.
- Never weaken an assertion to make a test pass, and never skip or disable a test. If a test contradicts its spec, stop and report it.
