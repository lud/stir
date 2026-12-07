---
name: cases
description: Write the test list of a spec for the stir flow, a tree per action whose leaves are the tests, each a distinct outcome, with the edge and error cases worth a test, then review it against the spec with fresh stir:test-list-reviewer subagents and with the user. Use when the user asks for the test list, the test cases or the cases of a spec, before implementing it with stir, or when the stir orchestrator has no test list.
allowed-tools: Bash(stirctl:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/stirctl:*)
---

# Test list

The test list turns a spec into the behaviours its tests will check. It is short, so it is
cheap to review, and a gap shows in a list where it hides in test code. Once settled, tests
are written from it, batch by batch, and code is written to pass the tests: a behaviour the
list misses is one nobody will test.

## 1. Where

Ask for the spec when it is not given. The list goes where the user says, or a rule of the
project points. Otherwise it goes in the directory of the test lists,
!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config testListDir` (`context/tests` when stir is not
configured), as `<name>.md`: `<name>` in kebab-case after the feature the spec describes,
the name the stir orchestrator gives its branch, `stir/<name>`. Choose it; the user does not
need to.

## 2. Write it

Read the spec, the code it builds on, and the existing tests of that code. The list has up
to three sections, each written only when it has entries:

- `### Added`: the new behaviours, as trees (below). Most lists have only this one.
- `### Updated`: existing tests that must check something else after the change.
- `### Deleted`: existing tests that go.

### Added

Write a tree for each action the spec names: a function call, a command, a button press,
a request.

- **The root is the action.**
- **A branch is a condition that changes the outcome**: an input, a state, a failure. Under
  it, the conditions that change the outcome again.
- **A leaf is one outcome**: what comes out, what is written, what is refused, what the
  user sees. **One leaf is one test.** Read from the root, a path says "given these
  conditions, this happens".

```markdown
- `mix report.export`
  - rows to export
    - no file at the destination: writes the CSV file, prints its path
    - a file at the destination: leaves it unchanged, asks before overwriting it
  - no row to export: writes nothing, says there is nothing to export
  - the destination cannot be written, whatever the reason: exits with status 1 and the
    error's own message
```

The leaves are the tests: their count is the size of the suite. Keep it in view, and give
it to the user with the list.

- **Branch only where the outcome differs.** Conditions with the same outcome are one
  branch: name the kind ("the destination cannot be written, whatever the reason"), not
  its members. Members become branches of their own only when their outcomes differ. A
  leaf never fans out: no "for each" in a leaf.
- **Failures grouped by what the user does about them.** A kind of failure is a branch of
  its own when the user acts differently on it (signs in again, waits, fixes an input).
  Every other failure is one branch, whose outcome relays the error's own message. When
  the spec lists failures "for example", they illustrate its rule: they are not a list to
  complete.
- **Every rule of the spec**, once, with the order of things when the spec states one.
- **The edges worth a branch.** Think through the edges of each rule: boundaries, empty and
  missing inputs, combinations of conditions, failures the spec does not name. Keep one
  when it happens in ordinary use of the feature, or when getting it wrong is silent or
  destructive: data lost, a file overwritten, a wrong result with no error. Leave out the
  others (see "Strict code" below).
- **Concrete where the spec is**: a value, a message, a path the spec gives is in the leaf.
  Where the spec leaves it open, the leaf stays open too ("a message saying it is
  offline").
- **Outcomes, not structure**: the leaves say what the actions the spec names do, not how
  the code is built. A spec about a low-level piece may have its functions as actions.
- **Nothing the spec does not ask for**, and nothing about behaviour the work does not
  change. A question the spec leaves open that a leaf depends on goes to the user: ask,
  and write the answer into the leaf once they decide.
- **Shared branches written once.** When several actions branch the same way (the same
  kinds of failure, the same states of a file), define those branches once, each with its
  outcome, and refer to them under each action. A reference puts those leaves under the
  action: count them.

### Updated and Deleted

Look at the existing tests the change touches, and only those:

- **Updated**: a test whose expected outcome changes, or that relies on something the
  change removes or redesigns (an old message, an internal detail of the code). Name the
  file and the test, as the framework shows it (its `describe` and its name), and say what
  it checks now. A test helper that must change is an entry too.
- **Deleted**: a test whose behaviour the change removes, or that an Added leaf repeats.
  Name the file and the test, and why it goes: the behaviour that no longer exists, or the
  leaf that covers it.

Existing tests the list does not name stay as they are.

```markdown
### Added

- `mix report.export`
  - ...

### Updated

- `test/report_test.exs`, "export writes the file": checks the new file name, `report.csv`

### Deleted

- `test/report_test.exs`, "export overwrites the file": the behaviour goes, a file at the
  destination is now kept (Added: "a file at the destination")
```

### Strict code

The code written from the list is strict: it handles the cases its tests name, and a case
no test names crashes it (an unmatched clause, a raised exception) instead of getting a
behaviour nobody chose. So an unlikely edge left out of the list fails loudly, which is
cheap. An edge where failing loudly is not acceptable is one to keep as a branch.

Leave out batches: the stir orchestrator groups the list into batches when it implements
it. When the user wants to choose them, write a `## Batch: <name>` heading above each
group, the riskiest batch first, each with its own sections.

## 3. Review

Start two fresh `stir:test-list-reviewer` subagents at once (two Agent calls in one
message), each with the path of the spec and the path of the list. Two reviewers do not
find the same things: two reads see more than one, in the time of one. A finding both
report is surely in the list; a finding only one reports may matter as much.

Each finding comes with a scenario: what someone does with the product, and what goes
wrong. Judge it as the reviewer wrote it, against what happens without it: the case it
names crashes loudly. Accept it only when that is not acceptable:

- the scenario happens in ordinary use of the feature: most users meet it, or one user
  meets it often;
- or the failure is silent or destructive: data lost, a file overwritten, a wrong result
  with no error, private data published.

A crash or a less helpful message in an unusual situation is no reason to accept. A member
of a kind the list already branches on is not a finding. Behaviour the work does not
change (another command, code that already works) is out of scope: reject it, and list it
to the user as out of scope, not as a question. Do not look for another use where a flaw
would matter. Reject the others too, with a one-line reason for the user. A spec gap goes
to the user. Fix the accepted ones in the list.

Then, while a round brings accepted findings, run another with one fresh reviewer, up to
!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config maxListReviewRounds` rounds (3 when stir is not
configured), the first pair counting as one. A fresh reviewer always finds something: your
bar ends the review, not the reviewer. A round with no accepted finding is the last. At the
cap, stop: the list goes to the user with the findings of the last round, and the user
decides whether to run another one.

## 4. The user settles it

Show the user the list, its number of leaves (the new tests), the number of tests it
updates and deletes, and the findings you rejected and why. They may change it, ask
for changes, or ask for another review round. The list is done when the user says so.

Do not commit it: stir commits it with the tests of the first batch. Close with how to go
on: `/stir:stir <spec>` with the path of the list.
