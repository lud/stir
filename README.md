# stir

Tired of steering? Try stirring!

Stir is a Claude Code plugin that implements a spec test-first, batch by batch.
One agent writes the tests, another writes the code that makes them pass, and
fresh reviewers check both. STIR stands for **S**pec, **T**est, **I**mplement,
**R**eview.

## Why

Left alone, an agent tends to write a large piece of code in one go, then add
tests that check only part of it, and sometimes delete the tests that get in its
way. Stir works the other way around, following the TDD philosophy.

Most of the effort goes into the tests. Each requirement of the spec becomes a
test, and the simplest code that passes those tests is the code you want.

The tests and the code are written by two agents with different goals. The test
writer wants the spec covered, and the implementer wants the tests green. The
implementer cannot change the tests, so it cannot make its job easier by
weakening them.

Stir decides for each edge case whether it deserves a test. A case gets a test
when leaving it out would break a guarantee of the spec: what the spec states
the product does, the feature working in ordinary use, and no harm nobody
notices, such as lost data or a wrong result the user relies on. Every other
case is a trade-off: it gets a test when it brings much, to the user or the
developer, for little code. An optimisation or a fallback nobody asked for gets
none. The implementer writes the code so that it crashes on every other case,
instead of doing something nobody specified.

## How it works

1. **Spec**: you give stir a spec. Your Claude session reads it, looks for the
   questions it leaves open, and asks you all of them before the work starts.
2. **Test**: your Claude session writes the test list, which is every case to
   test, grouped into batches. Reviewers check the list against the spec. Then
   the test writer writes the tests of a batch, and reviewers check them before
   any code exists.
3. **Implement**: the implementer writes the code. A gate refuses its work if it
   changed the tests or if your project's checks fail.
4. **Review**: fresh reviewers read the code. When they find a bug, a test is
   written for it, and the implementer fixes the code until that test passes.

The test list is written once. The tests, the implementation and the review are
then done for each batch in turn.

Your Claude session runs the flow: it holds the spec and decides which review
findings to act on. It works through every batch on its own, and stops only if
it finds a new gap in the spec, if an agent gets stuck, or after each batch if
you asked for that.

## Hooks

Stir puts all its rules in hooks:

- The gate is a hook that runs when the test writer or the implementer hands
  back its work. The agent cannot return its work until the checks pass, and it
  gets the failing check's output to fix it.
- The implementer starts only from the commit of the reviewed tests.
- The agents can read the git history and cannot change it.
- The reviewers receive the results of the checks that passed, so they spend
  their time on what no tool checks.
- When Claude ends a turn in your project, in a stir run or in any other
  session, the checks run, and Claude goes back to work if one fails.
  `/stir:user-check off` turns this off in your checkout, for every session,
  until `/stir:user-check on`.

Of course, escape hatches keep the agents from getting stuck in infinite loops.

Hooks are the most reliable way to hold an agent to a project's rules, but few
projects have them. With stir they come with the plugin, and `/stir:setup`
finds what they should check. It reads your CI configuration, your task runner,
your pre-commit hooks and the Claude Code hooks you already have, proposes the
checks, and runs each one before it writes it down.

## Who it is for

Stir is for developers who would rather review a finished branch than watch an
agent work. You start from a spec and end up with a branch that is yours to
review and merge.

Stir fits a feature of up to four batches, with at most about 80 tests per
batch. For a larger spec, stir proposes how to split it.

## Requirements

- Claude Code, in auto mode during a run
- git, in a repository with at least one commit
- Node 22.18 or later

## Installation

In Claude Code:

```
/plugin marketplace add lud/stir
/plugin install stir@stir
```

Then, in your project:

```
/stir:setup
```

The setup writes `.claude/stir.json`: which files are tests, and which checks
the test writer and the implementer must pass. It also adds `.stir/` to your
`.gitignore`: stir keeps the working documents of a run there, the test lists
and the specs it writes from a conversation.

To use stir in a project whose team does not, the setup can keep it out of the
repository instead: it writes `.claude/stir.local.json`, and has git ignore it
and `.stir/` for your clone only.

## Usage

With a spec in a markdown file:

```
/stir:stir specs/my-feature.md
```

Or discuss the feature with Claude first, then call `/stir:stir`: the
conversation becomes the spec, and stir writes it to a file in `.stir/` for
the agents to read. Move it with your specs if you want to keep it.

Stir asks the questions your spec leaves open, then builds every part of the
spec that is settled. The parts still waiting on a decision are left for a
later run, and stir records in the spec the parts it built, so the next run
starts where this one ended.

Stir drives git during the run, so start from a clean working tree. Unless you
are already on a branch for the feature, stir creates one, named
`stir/<name>`, or following your project's branch naming rules. The branch
starts with your specs as decided with stir, committed before any code. Then
stir commits as it works and leaves one commit per batch: the tests, the code,
and the parts it built recorded in your spec. The test list stays in `.stir/`,
out of git.

## Coverage with excuse

Stir works best with [excuse](https://github.com/lud/excuse-cli), a coverage
check that passes only when every untested line is listed with a reason. The
implementer has to write a reason for each line that no test reaches, and your
Claude session judges each reason. Code without a good reason is removed.
`/stir:setup` offers to set it up.

## Development

You need [just](https://github.com/casey/just) and excuse.

```
just check     # typecheck, tests, plugin validation
just install   # reinstall the plugin from this checkout
```
