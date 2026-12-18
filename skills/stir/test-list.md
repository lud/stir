# Test list

The test list turns a spec into the behaviours its tests will check. It is short, so it is
cheap to review, and a gap shows in a list where it hides in test code. Once reviewed, tests
are written from it, batch by batch, and code is written to pass the tests: a behaviour the
list misses is one nobody will test.

## 1. Where

You choose the path of the list once, when you create it. From then on, stir finds a list
by its first line, never by its name. The path holds to these rules:

- **In the directory of the test lists** (in the configuration), its name ending in
  `.test.md`: that is where stir looks for lists.
- **Its first line names its spec**, from the root of the project, or by its absolute path
  when it is outside: `Spec: docs/specs/sync.md`. That is how stir finds the list of a
  spec, and the spec of a list.
- **Never where another tool owns the files**, such as the documents of a project
  management tool, nor under a name taken by another file.

Within those, name it so that a reader recognises its spec: the spec's file name, with
`.test.md` in place of its extension; the name of its folder when the file name says
nothing (`spec.md`, `README.md`); beside the spec when the spec is in the directory of the
test lists, as the specs you write are (`<name>.md` gives `<name>.test.md`). When the name is
taken, by the list of another spec or of an earlier run of this one, add the part the list
covers, or a number (`signals-2.test.md`).

The user or a rule of the project may put the list elsewhere: follow them. A list outside
the directory of the test lists is one a later run finds only by its path.

## 2. Write it

The list covers the parts of the spec the run builds (`SKILL.md`, section 2): the defined
parts, not yet built. When it leaves open parts for a later run, its second line names
them, in the spec's words:

```markdown
Spec: docs/specs/signals.md
Left for a later run: the signal rows, the flags
```

The list has up to four sections, each written only when it has entries:

- `### Added`: the new behaviours, as trees (below). Most lists have only this one.
- `### Updated`: existing tests that must check something else after the change.
- `### Deleted`: existing tests that go.
- `### Fixtures`: the test data the tests need recorded from a real source, or changed.

When batches were agreed with the user (`SKILL.md`, section 3), each has its
`## Batch: <name>` heading, in their order, with its own sections.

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
  missing inputs, combinations of conditions, failures the spec does not name. Weigh each
  as `SKILL.md` says ("Minimal first"). Keep one that breaks a guarantee of the spec: what
  the spec states the product does, the feature working in ordinary use (most users meet
  the case, or one user meets it often), no harm no one notices in time (data lost, a file
  overwritten, a wrong result the user relies on, private data published). Keep one
  that is a trade-off only when handling it brings much (a clearer message, a better
  experience, easier work for the developer) for little code. Leave out the others, and the
  cases the spec accepts unhandled (see "Strict code" below).
- **What the source answers.** When an action reads from an external API or a library, its
  documentation says what can come back, not the spec. The leaves use the format it gives
  for each field and header the code reads; a value it documents as ordinary (a field that
  may be null) is a branch. A result the source marks as partial or degraded
  (`incomplete_results`, a truncation flag, a cursor to a next page) is a branch, handled or
  an error the user sees, unless the spec accepts it as it is (a later run makes up for
  it): read as complete with no decision, it is a wrong result nobody chose. What the
  library does on its own (an error it swallows, a retry, a value it normalises) is a branch
  when it changes the outcome. A field the code reads never gets a default that passes for
  a real answer.
- **Concrete where the spec is**: a value, a message, a path the spec gives is in the leaf.
  Where the spec leaves it open, the leaf stays open too ("a message saying it is
  offline").
- **Outcomes, not structure**: the leaves say what the actions the spec names do, not how
  the code is built. A spec about a low-level piece may have its functions as actions.
- **Nothing the spec does not ask for**: no optimisation, cache, fallback or retry it does
  not name, and nothing about behaviour the work does not change. A question the spec leaves open that a leaf depends on goes to the user: ask,
  and write the answer into the leaf and into the spec once they decide. When the user
  leaves it open and the leaf cannot be written without it, its part leaves the list
  (`SKILL.md`, "The scope is fixed with the list").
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

### Fixtures

A fixture is test data kept in a file: a payload, a sample file, a database dump. Some are
recorded from a real source: an API answer saved as test data, a VCR cassette, a snapshot
of a real output. The test writer makes the fixtures, never you. The list names those it
cannot make from the spec and the code alone:

- **A fixture recorded from a real source**, new or recorded again: its path, its source,
  and the request it records, as the spec or the leaves name it (the details query, the
  export endpoint). The source is named (`lud/jsv#170`), or given by the state it must be
  in when that state matters to the tests (an open pull request of `lud/jsv`). Recorded
  again: from the same source, or from which other.
- **An existing fixture that must change**, recorded or written by hand: its path, and
  what it holds now.

A fixture the test writer writes by hand for a new leaf needs no entry. A change to the
request the code sends (a field added to a query) is an entry for each recording of that
request: recorded again.

The source is a decision: when the spec does not give it, it is a spec gap, for the user.
The project's rules on what may be recorded (public data only, no personal data) apply.

To learn what the source answers, and so where the branches are, call it yourself, read
only, from your scratchpad: what goes into the project is the test writer's. Write the
leaves from the spec, not from what a recording holds.

```markdown
### Fixtures

- `tests/fixtures/github/pr_details_bot.json`: recorded from `lud/jsv#170`, a pull request
  opened by a bot, with the details query
- `tests/fixtures/github/pr_details.json`: recorded again with the new details query, from
  the same pull requests
```

### Strict code

The code is strict (`SKILL.md`, "Strict code"): an edge left out of the list crashes it,
loudly, which is cheap. An edge where failing loudly is not acceptable is one to keep as a
branch.

## 3. Review

Review it with `stir:test-list-reviewer` subagents, each given the path of the spec and the
path of the list, in rounds and judged as `SKILL.md` says ("Review rounds", "Judging
findings"), up to the cap of the test list review rounds in the configuration. Fix the
accepted findings in the list. At the cap, stop the review, and add the findings of the
last round to the summary: the user may ask for another round while the batches run.

## 4. Summary

The summary of the list: its path, its number of leaves (the new tests), the number of
tests it updates and deletes, the number of fixtures it records or changes, the parts left
for a later run, the findings you rejected and why, and the findings out of scope. It asks
nothing: the decisions the list needed reached the user as spec gaps while you wrote and
reviewed it, and they may still change the list, or ask for changes, while the batches
run. `SKILL.md` says when it goes to the user.
