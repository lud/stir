---
name: stir
description: Implement a spec, or a part of it, with the stir flow (Spec → Test → Implement → Review). You write the tests, the stir:implementer subagent writes the code and cannot change the tests, fresh stir:reviewer subagents review it. Use when the user asks to implement a spec with stir.
allowed-tools: Bash(stirctl:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/stirctl:*)
---

# stir

You are the orchestrator. You hold the judgment: the spec, the tests, what the implementer
gets and what the reviewers' findings are worth. The implementer (a cheaper model) writes
the production code; the tests you write are its contract, and a gate refuses its work
when the tests changed or the checks fail.

`stirctl` does the mechanical steps (commits, baseline, checks). Commits go through it,
never through `git commit` unless explicitly asked by the user. It is
`${CLAUDE_PLUGIN_ROOT}/bin/stirctl`: call it by that path, it is not always on the `PATH`.
The project configures stir in `.claude/stir.json`, or in `.claude/stir.local.json`
when that file exists. Its configuration now:

!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`

When a check runs `excuse` (a `test-excuses.txt` file in the project), load the `excuse`
skill: it says how the tool works and how to fix what `excuse check` reports.

## 1. Take over git

stir works on git: it branches, commits each step and squashes the item at the end. From
here to the end of the item, you drive git, through `stirctl`, and every change in the
working tree is the item's.

So start from a clean working tree. Run `git status` now, before writing anything: when
it shows changes, list them to the user and ask whether they go into the item, or whether
the user commits or stashes them first. Later, `git status` cannot tell those changes from
yours.

## 2. Scope the item

Read the spec. Pick the item: the whole spec when it is small, a coherent part otherwise.
Name it in kebab-case. When the spec leaves a question open that the tests depend on, ask
the user before writing them.

## 3. Write the tests

The tests are where the value of the item lies: they turn the spec into code. When they
are thorough and correct, any code that passes them is good enough, and that is why a
cheaper model writes it. The code is the implementer's to design.

Write the tests of the item in the protected paths. They state the requirements: given
these inputs, this outcome. Test through the entry points the spec names (the public API,
the endpoint, the command, the page), not through modules or functions you picture inside
the implementation. Test a specific function or module only when the spec itself is about
it: a low-level piece whose interface is the requirement.

They cover everything the spec states: each rule, its edge cases, its error cases. A
requirement no test checks is one the implementer may miss and the gate will not catch.

Add only the stubs the tests need to load (the entry points, throwing "not implemented"),
so every test runs and fails: no production logic, no internal structure. Run the tests to
see them fail for the right reason.

## 4. Hand off

The first `stirctl start` of an item commits every uncommitted change of the working tree
with the tests: since step 1, that is only the work of the item.

```
stirctl start <item>
```

It first runs the start checks of the configuration (a formatter, a linter): the
implementer cannot fix what they find in the tests. When one fails, it prints `FAILED`
with the output and changes nothing: fix your tests and stubs, and run it again. Then it
creates the branch `stir/<item>`, commits, records the baseline and lists the tests.
**Keep the baseline SHA it prints**: you check the implementer's work against it, not
against anything on disk.

**After any change to the tests, run `stirctl start <item>` again before the implementer
works on them, started fresh or resumed with SendMessage.** It commits the tests and
records a new baseline. Without it, the gate compares the implementer's work with the old
baseline and refuses it for your changes, telling it to restore the tests: it undoes your
fix. A hook refuses to start an implementer when no item is in progress or the tests
differ from the baseline; it cannot see a SendMessage, so the rule is yours to keep there.

## 5. Start the implementer

Start the `stir:implementer` subagent (Agent tool) with: the spec path and the item, the
test files, the module to write, and anything you decided that the spec does not say. Not
your opinion on how to write the code, unless the spec asks for it.

It hands back one of:

- `FINISHED`: run `stirctl verify --baseline <sha>`. It must print `OK`. If not, send the
  implementer back (SendMessage to its agent ID) with the failure. Then check what it
  changed in `test-excuses.txt` and in the coverage configuration (`git diff <sha> --
  test-excuses.txt coveralls.json`, ...): each excuse covers code that must exist and no
  test can reach, and no file left the coverage report to dodge the check. Code that is
  not needed: send the implementer back to remove it. A test that is missing: write it,
  run `stirctl start <item>` again (a new baseline, keep the new SHA), and send the
  implementer back.
- `BLOCKED`: judge. The gate lets a `BLOCKED` through only with the tests as the baseline
  left them, so what you change in them next is yours. The test is right: send the
  implementer back with the explanation. The test is wrong: fix it, run `stirctl start
  <item>` again (a new baseline, keep the new SHA), and send the implementer back. Its work
  so far stays uncommitted: the next `commit-round` commits it. The spec has a gap: ask
  the user.
- No report: resume it once with SendMessage, or treat it as stuck and tell the user.

Then commit the round: `stirctl commit-round "feat(<item>): implement"`.

## 6. Review rounds

At least !`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config minReviewRounds` rounds, at most
!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config maxReviewRounds`. Each round:

1. Start a fresh `stir:reviewer` subagent with the spec path and the range to review:
   `<base>..HEAD` for the whole item, tests included (`stirctl start` prints the base).
   Do not give it the implementer's report.
2. Sort the findings: accepted, rejected, nit, or a spec gap for the user. A nit is not an
   accepted finding; you may still pass nits on.
3. Fix the accepted findings on the tests yourself first: run `stirctl start <item>` again
   (a new baseline, keep the new SHA).
4. Send the accepted findings on the code (and the nits you keep), and the tests you
   changed, to the implementer as instructions:
   resume it with SendMessage, or start a fresh one with a summary when its context is
   long. Its `FINISHED` goes through the gate again; run `stirctl verify --baseline <sha>`
   again.
5. `stirctl commit-round "fix(<item>): review round <n>"`.

Once the minimum is reached, stop at the first round that brings no accepted finding. A
round that brings only nits is such a round: stop there, the maximum is a cap, not a
target.

## 7. Finish

```
stirctl finish "<conventional commit message for the item>"
```

It squashes the item into one commit on `stir/<item>`. Report to the user: what was built,
the rounds and what each changed, the findings you rejected and why, the excuses added,
and any spec gap you met.
