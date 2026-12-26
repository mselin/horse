---
paths:
  - "src/**"
  - "tools/**/*.mjs"
  - "tests/**/*.mjs"
---

# Source style

Judgment rules only. Anything a machine can check lives in `make check-fast`.

## A module reads like a text

Literate style: the code is written for the person who reads it, in the order that explains it. There is no
tangle step. The module you edit is the module that runs, and its prose is in JavaScript comments, which the
build strips from the page.

- A module opens with prose in a comment: what it is for, how it is loaded or run, the idea behind how it works, and what it leaves out on purpose. A reader who stops there knows whether to read on.
- The order is the order of the explanation. What the reader came for comes first, the exported class or function or a tool's main run, then what it needs, in the order it needs it. A `function` may stand below the code that calls it. A `const`, a `let` and a `class` may not: a line that runs when the module loads can use one only after the line that defines it.
- Each part of a module starts with a sentence or two on why it is there. The names say what it does.
- A number that was measured, taken from a source or tuned by eye says which, with its unit and the document in `docs/` that has the rest.
- A shader is part of the text. What each stage of the GLSL in a template string works out, and why, stands in a comment beside the string. A comment inside the string ships with the page, so it stays a short label.
- One idea to a module. A module that needs "and" to say what it is for is two modules.
- A module takes what it needs from another by importing it by name. Nothing is shared through globals.
- `src/main.js` is the page's entry module. It says in which order to read the others.

## The rest

- Names: descriptiveness proportional to scope. Exported and module-level names are distinctive enough to search for. Short locals are fine.
- One home per kind of helper: the directories in `.gates/helper-dirs`. Search there before writing a new one.
- A long or intricate function gets a header comment giving the approach and why, or gets split. The complexity gate fails a new one over the limit.
- No comment that restates code. A comment says why: an invariant, a rejected alternative, an external constraint with a link.
- Usage examples are executable (a test, or a case in one of the checks in `tools/`), not prose.
- Rationale for a change goes in its commit message. What outlives the change goes in the document for that part in `docs/`.
- Code that reaches the page counts against the size budget in `tools/size-check.mjs`, and so does a comment inside a shader string. JavaScript comments do not.
