---
name: setup
description: Set up the stir flow in the current project with the user. Checks the prerequisites (git, Node), offers `excuse` (strongly recommended), then writes the stir configuration, `.claude/stir.json` for the team or `.claude/stir.local.json` for the user only, and has git ignore the test lists' directory (`.stir/`). The configuration holds the protected test paths, the command listing the tests, the checks the test writer's tests must pass, the checks the implementer's work must pass, the checks run when Claude ends a turn outside a batch, the review rounds. Use when the user asks to set up or configure stir, or when stir says it is not set up.
allowed-tools: Bash(${CLAUDE_PLUGIN_ROOT}/bin/stirctl:*)
---

# Set up stir

stir implements a spec batch by batch, from a test list: the `stir:test-writer` subagent
writes the tests of a batch, the `stir:implementer` subagent writes the code and cannot
change the tests, a gate checks the work of both before they hand back, and fresh reviewers
review the tests, then the code. The project tells stir what the
tests are and what the gate checks, in `.claude/stir.json`, or in `.claude/stir.local.json`
when stir is for the user only.

Set it up with the user: propose from what you find in the project, ask, and write only
what the user agreed to. Look through the project before asking, then ask:

- Each question names what you found: the file, the command, its output. The user answers
  from the question alone.
- One decision per question. The options are concrete values (the globs, the commands),
  your recommendation first, each with what it changes for the implementer or the user.
- Ask independent questions together. Ask a question that depends on another answer once
  you have that answer.
- Settings with a default (the review rounds) are not questions: state them in the
  summary, the user changes them if they want.

A repository can hold several sub-projects, each with its own toolchain in its own
directory (`backend/` in Elixir, `mobile/` in SvelteKit). One configuration covers them
all, at the root of the repository, where stir runs every command. Go through the sections
below for each sub-project, then:

- Each check starts with `cd <dir> &&`, and its name says which sub-project it covers:
  `{"name": "backend: tests and coverage", "run": "cd backend && excuse check
  --run-coverage"}`.
- The protected globs start with the directory: `backend/test/**`,
  `mobile/src/**/*.test.ts`.
- The command listing the tests gets the `cd` too, and the commands of several
  sub-projects make one command: `(cd mobile && npx vitest list 2>/dev/null); (cd backend
  && ...)`.
- Each sub-project tested with `excuse` has its own `test-excuses.txt` and its own coverage
  check: `excuse` reads the nearest excuse file above the directory it runs in.
- Every check runs at every handback and every user check run, whatever sub-project the
  change touched: tell the user, with the times of the checks, when choosing the user
  checks (section 7).

The configuration now:

!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`

## 1. For the team, or for the user only

The test lists, and the specs stir writes when the spec is not a file, are the working
documents of a run: what the product must do is in the user's specs, what it does is in the
tests and the code. They go to the directory of the test lists (`testListDir`, `.stir` by
default, section 8), which git ignores: stir commits the tests and the code, never these
documents. The implementer works from the tests alone, and the tests are protected.

Ask whether stir is for the team or for the user alone, in the first questions: it decides
the file the setup writes and where git learns to ignore the directory.

- For the team: `.claude/stir.json`, and the directory in the project's `.gitignore`, both
  committed: a teammate never runs the setup, and their clone must ignore the directory
  too.
- For the user only, no trace of stir in the repository (a project whose team does not use
  stir): `.claude/stir.local.json`, and both it and the directory in the `info/exclude`
  file of the git directory, for this clone only.

When the configuration above is read from `.claude/stir.json`, the team uses stir: skip the
question, unless the user asks for settings of their own (`.claude/stir.local.json`,
section 9). An earlier setup may have committed the test lists: in the directory its
`testListDir` names, or in `context/stir`, the former default, when it names none (stir
now looks in `.stir`). When git tracks lists there, propose to move the directory to
`.stir`, the run in progress with it, and to remove the old lists from git (`git rm -r
--cached`): they are the working documents of runs that are over.

## 2. Prerequisites

- A git repository with at least one commit: `stirctl baseline` branches from it.
- Node 22.18 or later on the `PATH` (`node --version`): `stirctl` runs on it.
- Claude Code in auto mode during a run: a hook refuses to start the test writer and the
  implementer in any other permission mode.

`excuse` is optional and strongly recommended: it is the guarantee that the implementer
adds no untested code without a real reason. Its check, `excuse check --run-coverage`,
passes when the tests are green and every uncovered line is listed in `test-excuses.txt`
(one per sub-project) with a reason, and the orchestrator and the reviewers judge each reason. Without it, the
check only runs the tests, and untested code gets through unless a code reviewer spots it.

When the project, or one of its sub-projects, has no `test-excuses.txt`, ask whether to set
up `excuse` there now (strongly recommended, for the guarantee above) or check the tests
only, and name the coverage tool the setup would add.

Read the `excuse` skill before any step that touches `excuse`: installing or removing the
binary, setting it up in the project or taking it out (the excuse file, the coverage tool,
`coverage_command`), its hooks, its check among the stir checks. When it is not among your
skills, read it from the `skills/excuse/` directory of the `excuse-cli` repository
(https://github.com/lud/excuse-cli/tree/main/skills/excuse), and tell the user they can
install it with `npx skills add lud/excuse-cli`.

Setting `excuse` up needs the `excuse` binary on the `PATH` (`excuse --version`). When the
command is not found, install it as the skill's `install.md` says, once the user agrees.
Run `excuse --version` again to confirm.

## 3. Protected paths

The globs of the files the implementer must not change: the tests, and what they rely on
(fixtures, test helpers, snapshots, test configuration). Find them in the project
(`test/`, `tests/`, `spec/`, `__tests__/`, `*_test.exs`, `src/**/tests.rs`, ...) and
propose them. The gate compares them with the commit of the tests, so a glob too narrow
lets the implementer edit a test, and a glob too wide forbids it to write code it needs.

- Elixir: `test/**` covers the test files, `test/support/`, `test/test_helper.exs` and the
  fixtures.
- TypeScript and JavaScript: the tests often sit next to the code, so `test/**` alone
  misses them: `src/**/*.test.ts`, `src/**/*.spec.ts`, `**/__tests__/**`, the
  `__snapshots__` directories, and the setup files the test runner loads (`setupFiles` in
  `vitest.config.ts`, `setupFilesAfterEach` in the Jest configuration). Adapt the
  extensions (`.tsx`, `.js`, `.mts`) to the project.

The excuse files (`test-excuses.txt`) and the coverage configuration (`coveralls.json`,
the coverage section of `pyproject.toml`, ...) stay out of the protected paths, even
though they decide whether the coverage check passes. The implementer edits them by design:
it excuses code that must exist and no test can reach, and updates the excuses its own
changes move or make stale. Protected, a stale excuse would fail the coverage check with
no way for the implementer to fix it. The orchestrator holds it to account instead: it
checks every excuse and coverage setting the implementer changed, and the reviewers see
them in the diff they review. When the user or a note asks to protect these files,
explain this. A test configuration that also holds the coverage settings
(`vitest.config.ts`, `jest.config.js`) stays out of the protected paths for the same
reason.

## 4. The command listing the tests

Optional. A shell command printing one test name per line: the gate refuses a handback
that lost a test of the baseline (a test removed, skipped, or a test module unplugged).
Examples, to adapt and try:

- Rust: `cargo test -- --list 2>/dev/null | sed -n 's/: test$//p'`
- Vitest: `npx vitest list 2>/dev/null`
- Jest: `npx jest --listTests` prints the test files, not the tests: it catches a test file
  removed or unplugged, not a single test.
- Node's test runner (`.ts` files included: Node strips the types):
  `node --test --test-reporter=tap 2>/dev/null | sed -n 's/^ *# Subtest: //p'`
- Python: `pytest --collect-only -q 2>/dev/null | grep '::'`
- Elixir: ExUnit has no listing command; leave it out unless the project has one.

With pnpm, yarn or bun, call the binaries the way the project does (`pnpm exec vitest`,
`yarn vitest`, `bunx vitest`), here and in the checks below.

Run it and show the user its output.

## 5. Implementer checks

`implementerChecks`: the commands a `FINISHED` must pass, in order, each run with `sh -c` from the root of the
repository. The first that fails sends the implementer back with its output (the last 80
lines), and the next ones do not run. So a check exits with `0` when the work is good, and
otherwise prints what the implementer must fix.

- Tests and coverage first: `excuse check --run-coverage` when the project has a
  `test-excuses.txt` with a `coverage_command` (the `excuse` skill sets it up), otherwise
  the test command. One such check for each sub-project. Its output must show the failing tests: with `excuse`, the coverage
  command writes the test results on stderr. A test command runs once and exits: `vitest
  run`, not `vitest`, which watches the files when started from a terminal; no `--watch`.
  When `excuse` is new to the project, the existing code likely has uncovered lines, and
  the check fails before the implementer writes anything. Show the user what `excuse
  check` reports and ask: excuse them all now with one reason (a baseline to clear later),
  sort them now (test, remove or excuse each), or check the tests only until they are
  cleared.
- Then what the project runs before a commit: a compiler or type checker, a formatter in
  check mode, a linter, a static analysis, a task of the project that runs several of
  them. Find them wherever the project keeps them, as a rule of thumb: the CI
  configuration, a task runner when there is one (`just`, `make`, the `scripts` of
  `package.json`, mix aliases, ...), pre-commit hooks (`.husky/`, `lint-staged`,
  `.pre-commit-config.yaml`), the contributing docs. Projects differ: when none of these
  says, ask the user. A project task that also runs the tests runs them twice: propose its
  steps without the tests, as separate checks so a failure names its check. Slow checks
  (Dialyzer, a security scan) can stay with CI, for faster handbacks: offer it. Ask the
  user for others. The usual ones are below.
- A check must not write into the protected paths: a formatter that rewrites the tests
  makes the gate refuse every handback. Prefer check modes (`mix format
  --check-formatted`, `prettier --check`, `cargo fmt --check`). A task of the project
  often writes: `mix format`, `eslint --fix`, an npm `format` or `lint:fix` script, a
  `lint-staged` setup. Propose the tool it calls, in check mode.
- Name each check by what it covers, not by its command: the agents read the names. The
  code reviewers get the names, commands and output of the checks that passed, and leave
  what they cover alone. A task of the project says little to an agent: `npm run lint`,
  `mix check`, `make ci`, `mix libdev.check`. `"static checks: compiler warnings, credo,
  format, docs, dialyzer"` or `"lint: eslint with the typescript-eslint rules, no
  warnings"` says what is settled. For a task that runs several tools, read what it runs
  (its help, its definition, its configuration) and list them in the name: stir only
  prints the name, it knows nothing of the command.

In Elixir:

- `mix compile --warnings-as-errors`: always one of the checks, whatever the project does
  in its CI, as its own check, before the static analysis. Except with `mix libdev.check`
  (below), which compiles first and fails on the warnings of the code and the test
  support code.
- `mix test --exclude test --include __none__ --warnings-as-errors`, in a project without
  `mix libdev.check`: loads the test files without running them and fails on their
  warnings. The implementer's code can cause one (a function it marks `@deprecated`, a
  match the type checker sees can never succeed), and a run of the tests only prints it.
  `--exclude test` leaves out every test; `--include __none__` replaces the include
  filters set by `test_helper.exs` or the config, which would run the tests they name.
  Its `--warnings-as-errors` covers the test files only: the compile check stays.
- `mix format --check-formatted`.
- `mix credo --strict`, or `mix credo` when the project's `.credo.exs` sets the level.
- `mix deps.unlock --check-unused`: no dependency left in `mix.lock` that `mix.exs` no
  longer names.
- `mix dialyzer`: slow on its first run, which builds the PLT; offer to leave it to CI.
- `mix sobelow --exit` in a Phoenix project that uses Sobelow.
- `mix libdev.check`: compiler warnings, format, credo, docs, docs coverage, unused
  dependencies, hex audit, sobelow, dialyzer and the tests. Propose `mix libdev.check
  --tool-output failures --skip test --skip hex_audit`:
  - `--tool-output failures` prints the end of the output of the failing checks and the
    summary, and keeps the output of the passing ones out. libdev takes it from 0.7.0;
    with an older libdev in `mix.lock`, use `--failures-only`, its former name, which
    0.7.0 still accepts with a deprecation warning.
  - The tests run in their own check, above.
  - `hex.audit` fails as soon as an advisory is published against a dependency, a
    failure the implementer cannot fix, often before a fixed version exists: it stays
    with CI.
  - `docs_check` fails on a new public module or function without its docs: offer to skip
    it when the project writes its docs after the code.
  - The summary prints `test skipped`: say in the name of the check where the tests run,
    for the reviewers, as in `"static checks: compiler warnings, credo, format, docs,
    unused deps, sobelow, dialyzer (the tests run in the coverage check, hex audit in
    CI)"`.
- The other tasks that run several of them: a `precommit` or `ci` alias in `mix.exs`, `mix
  check` (ex_check). The `precommit` alias of a new Phoenix project
  runs `mix format`, which rewrites the files, and the tests: propose its other steps,
  with `mix format --check-formatted`. `mix check` runs the tests too: `mix check --except
  ex_unit` leaves them out.

In TypeScript:

- `npx tsc --noEmit`: the type checker, with the configuration the project checks with
  (`-p tsconfig.app.json`, `tsc -b` for project references, `vue-tsc --noEmit` for Vue
  files). Always one of the checks: Vitest, Jest with Babel or SWC, and Node strip the
  types without checking them, so the tests pass on code that does not type check.
- `npx eslint .`, with `--max-warnings=0` when the project fails on warnings (its CI or its
  `lint` script says).
- `npx prettier --check .`, or `npx biome ci .` when the project uses Biome (lint and
  format, without writing).
- The type checker of the framework when its files are not plain TypeScript: `astro
  check`, `svelte-check`.

Look at the hooks too: the project's (`.claude/settings.json`,
`.claude/settings.local.json`) and those of its plugins. A `Stop` hook that checks the
whole tree (tests, formatter, linter, `excuse`) runs checks the project relies on: its
commands become checks, when the checks above do not cover them yet. What becomes of the
hook itself is in section 7. A hook in `.claude/settings.local.json` is likely private to
the user: ask before turning its commands into checks of the shared `.claude/stir.json`.
When they stay private, advise `.claude/stir.local.json` (section 9) for these checks.

## 6. Test writer checks

`testWriterChecks`: the commands a `FINISHED` of the test writer must pass, in order, each
run with `sh -c` from the root of the repository, the same shape as `implementerChecks`.
`stirctl baseline` runs them too before it commits the tests: the first that fails stops
`baseline` with its output, and nothing is committed. They catch what the test writer leaves
in the tests and the implementer cannot fix, the tests being protected: an unformatted test
file, a construct the linter rejects.

- Propose the implementer checks that look at the test files without running them: the
  formatter in check mode, the linter. A check that covers the test files and fails on
  them fails every `FINISHED`, whatever the implementer does: the test writer checks stop that
  before the implementer starts.
- The code compiling with warnings as errors, everything the test writer touches: its
  stubs, the test support code, the test files. A warning in the test support code or a
  test file, the implementer cannot fix; a warning in a stub, the test writer must not
  leave (it writes stubs that compile without warnings).
  - In Elixir, recommend these two checks, in this order:
    - `MIX_ENV=test mix compile --warnings-as-errors`: compiles `lib` and the test support
      paths of the test environment;
    - `mix test --exclude test --include __none__ --warnings-as-errors`: loads the test
      files without running them; its `--warnings-as-errors` covers the test files only.
      `--include __none__` replaces the include filters set by `test_helper.exs` or the
      config, which would run the tests they name: they fail, the code not being written
      yet.
  - In TypeScript, recommend the type checker of the implementer checks, `npx tsc
    --noEmit`, when its configuration includes the test files: a type error in a test is
    one the implementer cannot fix, and the test runner does not report it. When the
    configuration leaves the tests out (its `include` or `exclude`), look for the one that
    covers them (a `tsconfig.test.json`, a `tsconfig` in `test/`), or ask the user
    whether to add one that extends it.
- Not the tests: they fail on purpose when `baseline` runs, the code not being written yet.
- None is fine: `testWriterChecks` is optional.

## 7. User checks

The stir plugin has a `Stop` hook: when Claude ends a turn in any session of the project,
it runs the user checks and sends Claude back with the first that fails, its name, command
and the end of its output. A turn that changed the code ends with the checks green, outside
stir as inside. It keeps out of stir's way:

- It does nothing while a batch is in progress, from `stirctl baseline` to `stirctl
  finish`: the tests are red by design then.
- It reports a failure once for the same files. Claude can end its turn on files it cannot
  fix now (work in progress the user left) by saying so; the next change to the files runs
  the checks again.
- It skips files unchanged since the checks passed: a turn that only answers a question
  costs nothing once the checks passed. A change anywhere runs every check: in a project
  with sub-projects, a change to one also runs the checks of the others. A check that writes files git does not ignore (a
  report, a snapshot) makes the next turn run the checks again: propose to ignore them.
  The test lists' directory (`testListDir`) is left out: writing a test list does not run
  the checks, and code in that directory is not checked.
- It stops the checks after 15 minutes, with nothing reported: a list slower than that
  belongs to CI.

`stirctl user-check` runs the same checks from a shell, a CI job or another tool's hook:
exit code `2` when one fails, `1` when it cannot run them.

`userChecks` holds them, the same shape as `implementerChecks`. Without the key, they are
the implementer checks. Run each implementer check once, timed, if not done yet, and ask
the user, with the times, whether to turn the hook on:

- On, with the implementer checks (recommended): leave `userChecks` out. One list to keep.
- On, with other checks: a list of their own, when an implementer check is too slow to run
  at the end of every turn that changed the code (Dialyzer, the coverage run of a large
  suite), or when the user wants a check that only runs outside batches. Propose the
  implementer checks without the slow ones. Keep `excuse check --run-coverage` when it
  runs in seconds: a turn that adds code then ends with the code tested, or excused with
  a reason.
- Off: `"userChecks": []`. The hook does nothing.

The user can also turn the hook off for a while with `/stir:user-check off`, then
`/stir:user-check on`, the configuration being the same: a file in the test lists'
directory, `user-check-off`, turns it off for every session of the checkout. `stirctl
user-check` still runs the checks.

The `Stop` hooks that check the whole tree (section 5) do the user checks' job, and fail
while a batch is in progress: the tests are red until the implementer is done, its files
half written. For each one:

- A hook of the project: propose to remove it, its commands being checks now. Kept, it
  runs the same checks as the user checks at the end of a turn. A user who keeps it, or
  turns the user checks off, makes it skip while a batch is in progress: the file
  `$(git rev-parse --git-dir)/stir/batch.json` exists from `stirctl baseline` to `stirctl
  finish`, for example `test -e "$(git rev-parse --git-dir)/stir/batch.json" ||
  <command>`.
- A hook of the project that already skips during a batch (it tests `stir/batch.json`, as
  an earlier stir setup proposed) is the user checks done by hand: propose to migrate it,
  its commands as user checks and the hook removed.
- `excuse`'s own hook (`excuse hook claude-code check`): when the user checks run `excuse
  check`, the coverage runs twice at the end of a turn. Propose to keep one, the user
  checks by default (they skip during a batch).
- A hook of a plugin is not the project's to change: tell the user it will interfere, so
  they can ask its author for the same skip.

A user who wants it on or off for themselves only, the team choosing otherwise, sets
`userChecks` in `.claude/stir.local.json` (section 9).

## 8. Review rounds and test lists

`minReviewRounds` (1 by default) and `maxReviewRounds` (5 by default): the rounds of the
review of the production code, the first being two reviewers at once. `maxListReviewRounds` (3 by default):
the cap of the test list review. `testListDir` (`.stir` by default): the directory of the
test lists, and of the specs stir writes when the spec is not a file, one git ignores
(section 1). Keep the defaults unless the user wants others.

## 9. Write and try

Write `.claude/stir.json`, or `.claude/stir.local.json` for the user only (section 1).
For example, a TypeScript project tested with Vitest, its tests next to the code:

```json
{
  "protected": ["src/**/*.test.ts", "test/**"],
  "listTests": "npx vitest list 2>/dev/null",
  "implementerChecks": [
    {"name": "tests and coverage", "run": "excuse check --run-coverage"},
    {"name": "types: tsc on the code and the tests", "run": "npx tsc --noEmit"},
    {"name": "lint: eslint with the typescript-eslint rules, no warnings", "run": "npx eslint . --max-warnings=0"},
    {"name": "format: prettier", "run": "npx prettier --check ."}
  ],
  "testWriterChecks": [
    {"name": "types: tsc on the code and the tests", "run": "npx tsc --noEmit"},
    {"name": "lint: eslint with the typescript-eslint rules, no warnings", "run": "npx eslint . --max-warnings=0"},
    {"name": "format: prettier", "run": "npx prettier --check ."}
  ]
}
```

An Elixir project:

```json
{
  "protected": ["test/**"],
  "implementerChecks": [
    {"name": "tests and coverage", "run": "excuse check --run-coverage"},
    {"name": "compiler warnings", "run": "mix compile --warnings-as-errors"},
    {"name": "compiler warnings: test files", "run": "mix test --exclude test --include __none__ --warnings-as-errors"},
    {"name": "format", "run": "mix format --check-formatted"},
    {"name": "lint: credo strict", "run": "mix credo --strict"}
  ],
  "testWriterChecks": [
    {"name": "compiler warnings: code, stubs and test support", "run": "MIX_ENV=test mix compile --warnings-as-errors"},
    {"name": "compiler warnings: test files", "run": "mix test --exclude test --include __none__ --warnings-as-errors"},
    {"name": "format", "run": "mix format --check-formatted"},
    {"name": "lint: credo strict", "run": "mix credo --strict"}
  ]
}
```

Then:

1. Run `${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`: it reads the file back, or says what is
   wrong in it.
2. Run each implementer check and test writer check once and tell the user whether it passes on the code
   as it is: a check that fails now will fail every `FINISHED`, whatever the implementer
   does, and a test writer check that fails now will refuse every `FINISHED` of the test writer
   and stop every `stirctl baseline`. Then run `${CLAUDE_PLUGIN_ROOT}/bin/stirctl
   user-check`, unless the user turned the user checks off: a check that fails now sends
   Claude back at the end of its next turn.
3. Have git ignore the directory of the test lists, `.stir/` unless `testListDir` says
   otherwise:
   - For the team: add it to the project's `.gitignore`.
   - For the user only: add it and `.claude/stir.local.json` to the `info/exclude` file of
     the git directory (`git rev-parse --git-path info/exclude`), unless the user prefers
     their global gitignore (`git config core.excludesFile`), for every project. Never to
     the project's `.gitignore`: it is committed.

   Then check that git ignores them: `git check-ignore .stir/` (and
   `.claude/stir.local.json` for the user only) prints them.
4. For the team:
   - For teammates to get stir, the plugin is enabled at project scope: `enabledPlugins`
     in the committed `.claude/settings.json`, with the plugin's ID as `/plugin` shows it
     (`stir@<marketplace>`). Not needed when the user loads it with `--plugin-dir`.
   - Tell the user to commit `.claude/stir.json` and `.gitignore`; do not commit them
     yourself unless asked.

   For the user only, the plugin stays enabled at user scope, and the project's
   `.claude/settings.json` is left as it is.

In a team setup, a user who wants other settings than the team's (other checks, more
review rounds) writes `.claude/stir.local.json`: when it exists, stir reads it instead of `.claude/stir.json`,
entirely (no merge). It stays out of git: in the global gitignore
(`**/.claude/stir.local.json`) or the project's `.gitignore`; `stirctl` never commits it
either way.

Close with how to start: `/stir:stir <path of a spec>`.
