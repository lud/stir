---
name: setup
description: Set up the stir flow in the current project with the user. Checks the prerequisites (git, Node, the excuse skill), then writes `.claude/stir.json`, the stir configuration: the protected test paths, the command listing the tests, the checks the implementer's work must pass, the review rounds. Use when the user asks to set up or configure stir, or when stir says it is not set up.
allowed-tools: Bash(${CLAUDE_PLUGIN_ROOT}/bin/stirctl:*)
---

# Set up stir

stir implements a spec in four steps: the main session writes the tests, the
`stir:implementer` subagent writes the code and cannot change the tests, a gate checks its
work before it hands back, and fresh reviewers review it. The project tells stir what the
tests are and what the gate checks, in `.claude/stir.json`.

Set it up with the user: propose from what you find in the project, ask, and write only
what the user agreed to. The configuration now:

!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`

## 1. Prerequisites

- A git repository with at least one commit: `stirctl start` branches from it.
- Node 22.18 or later on the `PATH` (`node --version`): `stirctl` runs on it.
- The `excuse` skill, when it is not among your skills: tell the user to install it with
  `npx skills add lud/excuse-cli`. The usual check of stir is `excuse check
  --run-coverage`: the tests are green and every uncovered line is excused. The skill
  installs the `excuse` binary (its `install.md`) and sets up a project for it. stir can do
  without `excuse`, with a check that only runs the tests.

## 2. Protected paths

The globs of the files the implementer must not change: the tests, and what they rely on
(fixtures, test helpers, snapshots, test configuration). Find them in the project
(`test/`, `tests/`, `spec/`, `__tests__/`, `*_test.exs`, `src/**/tests.rs`, ...) and
propose them. The gate compares them with the commit of the tests, so a glob too narrow
lets the implementer edit a test, and a glob too wide forbids it to write code it needs.

## 3. The command listing the tests

Optional. A shell command printing one test name per line: the gate refuses a handback
that lost a test of the baseline (a test removed, skipped, or a test module unplugged).
Examples, to adapt and try:

- Rust: `cargo test -- --list 2>/dev/null | sed -n 's/: test$//p'`
- Node: `node --test --test-reporter=tap 2>/dev/null | sed -n 's/^ *# Subtest: //p'`
- Python: `pytest --collect-only -q 2>/dev/null | grep '::'`
- Elixir: ExUnit has no listing command; leave it out unless the project has one.

Run it and show the user its output.

## 4. Checks

The commands a `FINISHED` must pass, in order, each run with `sh -c` from the root of the
repository. The first that fails sends the implementer back with its output (the last 80
lines), and the next ones do not run. So a check exits with `0` when the work is good, and
otherwise prints what the implementer must fix.

- Tests and coverage first: `excuse check --run-coverage` when the project has a
  `test-excuses.txt` with a `coverage_command` (the `excuse` skill sets it up), otherwise
  the test command. Its output must show the failing tests: with `excuse`, the coverage
  command writes the test results on stderr.
- Then what the project runs before a commit: a formatter in check mode, a linter, a type
  checker, a task of the project (`mix libdev.check`, `just check`, ...). Look in the CI
  configuration, `justfile`, `Makefile`, `package.json` scripts and `mix.exs` aliases, and
  propose them. Ask the user for others.
- A check must not write into the protected paths: a formatter that rewrites the tests
  makes the gate refuse every handback. Prefer check modes (`mix format
  --check-formatted`, `cargo fmt --check`).

## 5. Review rounds

`minReviewRounds` (2 by default) and `maxReviewRounds` (3 by default). Keep the defaults
unless the user wants others.

## 6. Write and try

Write `.claude/stir.json`, for example:

```json
{
  "protected": ["test/**"],
  "listTests": "node --test --test-reporter=tap 2>/dev/null | sed -n 's/^ *# Subtest: //p'",
  "checks": [
    {"name": "tests and coverage", "run": "excuse check --run-coverage"},
    {"name": "lint", "run": "npx eslint ."}
  ],
  "minReviewRounds": 2,
  "maxReviewRounds": 3
}
```

Then:

1. Run `${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`: it reads the file back, or says what is
   wrong in it.
2. Run each check once and tell the user whether it passes on the code as it is: a check
   that fails now will fail every `FINISHED`, whatever the implementer does.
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
