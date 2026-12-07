---
name: setup
description: Set up the stir flow in the current project with the user. Checks the prerequisites (git, Node, the excuse skill), then writes `.claude/stir.json`, the stir configuration: the protected test paths, the command listing the tests, the checks the test writer's tests must pass, the checks the implementer's work must pass, the review rounds. Use when the user asks to set up or configure stir, or when stir says it is not set up.
allowed-tools: Bash(${CLAUDE_PLUGIN_ROOT}/bin/stirctl:*)
---

# Set up stir

stir implements a spec batch by batch, from a test list: the `stir:test-writer` subagent
writes the tests of a batch, the `stir:implementer` subagent writes the code and cannot
change the tests, a gate checks the work of both before they hand back, and fresh reviewers
review the tests, then the code. The project tells stir what the
tests are and what the gate checks, in `.claude/stir.json`.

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

The configuration now:

!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`

## 1. Prerequisites

- A git repository with at least one commit: `stirctl start` branches from it.
- Node 22.18 or later on the `PATH` (`node --version`): `stirctl` runs on it.
- The `excuse` skill, when it is not among your skills: tell the user to install it with
  `npx skills add lud/excuse-cli`. The usual check of stir is `excuse check
  --run-coverage`: the tests are green and every uncovered line is excused. The skill
  installs the `excuse` binary (its `install.md`) and sets up a project for it. stir can do
  without `excuse`, with a check that only runs the tests. When the project has no
  `test-excuses.txt`, ask whether to set up `excuse` now (recommended) or check the tests
  only, and name the coverage tool the setup would add.

## 2. Protected paths

The globs of the files the implementer must not change: the tests, and what they rely on
(fixtures, test helpers, snapshots, test configuration). Find them in the project
(`test/`, `tests/`, `spec/`, `__tests__/`, `*_test.exs`, `src/**/tests.rs`, ...) and
propose them. The gate compares them with the commit of the tests, so a glob too narrow
lets the implementer edit a test, and a glob too wide forbids it to write code it needs.

The excuse file (`test-excuses.txt`) and the coverage configuration (`coveralls.json`,
the coverage section of `pyproject.toml`, ...) stay out of the protected paths, even
though they decide whether the coverage check passes. The implementer edits them by design:
it excuses code that must exist and no test can reach, and updates the excuses its own
changes move or make stale. Protected, a stale excuse would fail the coverage check with
no way for the implementer to fix it. The orchestrator holds it to account instead: it
checks every excuse and coverage setting the implementer changed, and the reviewers see
them in the diff they review. When the user or a note asks to protect these files,
explain this.

## 3. The command listing the tests

Optional. A shell command printing one test name per line: the gate refuses a handback
that lost a test of the baseline (a test removed, skipped, or a test module unplugged).
Examples, to adapt and try:

- Rust: `cargo test -- --list 2>/dev/null | sed -n 's/: test$//p'`
- Node: `node --test --test-reporter=tap 2>/dev/null | sed -n 's/^ *# Subtest: //p'`
- Python: `pytest --collect-only -q 2>/dev/null | grep '::'`
- Elixir: ExUnit has no listing command; leave it out unless the project has one.

Run it and show the user its output.

## 4. Implementer checks

`implementerChecks`: the commands a `FINISHED` must pass, in order, each run with `sh -c` from the root of the
repository. The first that fails sends the implementer back with its output (the last 80
lines), and the next ones do not run. So a check exits with `0` when the work is good, and
otherwise prints what the implementer must fix.

- Tests and coverage first: `excuse check --run-coverage` when the project has a
  `test-excuses.txt` with a `coverage_command` (the `excuse` skill sets it up), otherwise
  the test command. Its output must show the failing tests: with `excuse`, the coverage
  command writes the test results on stderr.
  When `excuse` is new to the project, the existing code likely has uncovered lines, and
  the check fails before the implementer writes anything. Show the user what `excuse
  check` reports and ask: excuse them all now with one reason (a baseline to clear later),
  sort them now (test, remove or excuse each), or check the tests only until they are
  cleared.
- Then what the project runs before a commit: a formatter in check mode, a linter, a type
  checker, a static analysis, a task of the project that runs several of them. Find them
  wherever the project keeps them, as a rule of thumb: the CI configuration, a task runner
  when there is one (`just`, `make`, npm scripts, mix aliases, ...), pre-commit hooks, the
  contributing docs. Projects differ: when none of these says, ask the user. A project
  task that also runs the tests runs them twice: propose its steps without the tests, as
  separate checks so a failure names its check. Slow checks (type checker, security scan)
  can stay with CI, for faster handbacks: offer it. Ask the user for others.
- In Elixir, the code compiling with warnings as errors is one of the checks, whatever
  the project does in its CI: `mix compile --warnings-as-errors`, as its own check, before
  the static analysis.
- A check must not write into the protected paths: a formatter that rewrites the tests
  makes the gate refuse every handback. Prefer check modes (`mix format
  --check-formatted`, `cargo fmt --check`).
- Name each check by what it covers, not by its command: the agents read the names. The
  code reviewers get the names, commands and output of the checks that passed, and leave
  what they cover alone. `mix libdev.check` says little to an agent; `"static checks:
  compiler warnings, credo, format, docs, dialyzer"` says what is settled. For a task that
  runs several tools, read what it runs (its help, its definition, its configuration) and
  list them in the name: stir only prints the name, it knows nothing of the command.

Look at the hooks too: the project's (`.claude/settings.json`,
`.claude/settings.local.json`) and those of its plugins. A `Stop` hook that checks the
whole tree (tests, formatter, linter, `excuse`) does the gate's job outside stir, and
fails while a batch is in progress: the tests are red until the implementer is done, its
files half written. For each one:

- Its commands become checks, when the checks above do not cover them yet.
- The hook stays, for sessions without stir, and skips while a batch is in progress: the
  file `$(git rev-parse --git-dir)/stir/batch.json` exists from `stirctl start` to
  `stirctl finish`. Propose the change to a hook of the project, for example
  `test -e "$(git rev-parse --git-dir)/stir/batch.json" || <command>`. A hook of a plugin
  is not the project's to change: tell the user it will interfere, so they can ask its
  author for the same skip.
- A hook in `.claude/settings.local.json` is likely private to the user: ask before
  turning its commands into checks of the shared `.claude/stir.json`. When they stay
  private, advise `.claude/stir.local.json` (see below) for these checks.

## 5. Test writer checks

`testWriterChecks`: the commands a `FINISHED` of the test writer must pass, in order, each
run with `sh -c` from the root of the repository, the same shape as `implementerChecks`.
`stirctl start` runs them too before it commits the tests: the first that fails stops
`start` with its output, and nothing is committed. They catch what the test writer leaves
in the tests and the implementer cannot fix, the tests being protected: an unformatted test
file, a construct the linter rejects.

- Propose the implementer checks that look at the test files without running them: the
  formatter in check mode, the linter. A check that covers the test files and fails on
  them fails every `FINISHED`, whatever the implementer does: the test writer checks stop that
  before the implementer starts.
- The code compiling with warnings as errors, everything the test writer touches: its
  stubs, the test support code, the test files. A warning in the test support code or a
  test file, the implementer cannot fix; a warning in a stub, the test writer must not
  leave (it writes stubs that compile without warnings). In Elixir, recommend these two
  checks, in this order:
  - `MIX_ENV=test mix compile --warnings-as-errors`: compiles `lib` and the test support
    paths of the test environment;
  - `mix test --exclude test --warnings-as-errors`: loads the test files without running
    them; its `--warnings-as-errors` covers the test files only.
- Not the tests: they fail on purpose when `start` runs, the code not being written yet.
- None is fine: `testWriterChecks` is optional.

## 6. Review rounds and test lists

`minReviewRounds` (1 by default) and `maxReviewRounds` (5 by default): the rounds of the
code review, the first being two reviewers at once. `maxListReviewRounds` (3 by default):
the cap of the test list review. `testListDir` (`context/tests` by default): the directory
of the test lists. Keep the defaults unless the user wants others.

## 7. Write and try

Write `.claude/stir.json`, for example:

```json
{
  "protected": ["test/**"],
  "listTests": "node --test --test-reporter=tap 2>/dev/null | sed -n 's/^ *# Subtest: //p'",
  "implementerChecks": [
    {"name": "tests and coverage", "run": "excuse check --run-coverage"},
    {"name": "lint: eslint on the whole project", "run": "npx eslint ."}
  ],
  "testWriterChecks": [
    {"name": "lint: eslint on the whole project", "run": "npx eslint ."}
  ]
}
```

Then:

1. Run `${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`: it reads the file back, or says what is
   wrong in it.
2. Run each implementer check and test writer check once and tell the user whether it passes on the code
   as it is: a check that fails now will fail every `FINISHED`, whatever the implementer
   does, and a test writer check that fails now will refuse every `FINISHED` of the test writer
   and stop every `stirctl start`.
3. For teammates to get stir, the plugin is enabled at project scope: `enabledPlugins` in
   the committed `.claude/settings.json`, with the plugin's ID as `/plugin` shows it
   (`stir@<marketplace>`). Not needed when the user loads it with `--plugin-dir`.
4. Tell the user to commit `.claude/stir.json`; do not commit it yourself unless asked.

A user who wants other settings than the team's (other checks, more review rounds) writes
`.claude/stir.local.json`: when it exists, stir reads it instead of `.claude/stir.json`,
entirely (no merge). It stays out of git: in the global gitignore
(`**/.claude/stir.local.json`) or the project's `.gitignore`; `stirctl` never commits it
either way.

Close with how to start: `/stir:stir <path of a spec>`.
