# Test list

The test list turns a spec into the behaviours its tests will check. It is short, so it is
cheap to review, and a gap shows in a list where it hides in test code. Once reviewed, tests
are written from it, batch by batch, and code is written to pass the tests: a behaviour the
list misses is one nobody will test.

## 1. Where

You choose the path of the list once, when you create it. From then on, stir finds a list
by its first line, never by its name. The path holds to these rules:

- **Inside the repository**: stir protects the list from the implementer, and a path
  outside is not protected. When the directory of the test lists is one git ignores (a
  setup the user keeps out of git), the list is not protected either: that is the user's
  choice.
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
taken by the list of another spec, choose another.

The user or a rule of the project may put the list elsewhere: follow them. A list outside
the directory of the test lists is one a later run finds only by its path.

## 2. Read first

Read the spec, the code it builds on, and the existing tests of that code: done already
when you looked for the gaps of the spec (`SKILL.md`, section 2).

When the project has skills or written conventions for the kind of code the spec adds (an
HTTP client, a database layer, the layout of its modules), load them before writing the
list. They decide where each piece of logic lives, and so under which action a leaf goes:
the adapter that parses a payload, or the feature that uses it. Note their names: the test
writer and the implementer get them too.

## 3. Write it

The list has up to three sections, each written only when it has entries:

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
  and write the answer into the leaf and into the spec once they decide.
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

Write a `## Batch: <name>` heading above each batch agreed with the user (`SKILL.md`,
section 3), in their order, each with its own sections. When the user asked for the list
only, leave out batches: a later run chooses them.

## 4. Review

Start two fresh `stir:test-list-reviewer` subagents at once (two Agent calls in one
message), each with the path of the spec and the path of the list. Judge their findings
as for every review (see "Judging findings"), and fix the accepted ones in the list. A
spec gap goes to the user.

Then, while a round brings accepted findings, run another with one fresh reviewer, up to
the cap of the test list review rounds in the configuration, the first pair counting as
one. A round with no accepted finding is the last. At the cap, stop the review, and add the
findings of the last round to the summary: the user may ask for another round while the
batches run.

## 5. Tell the user

The summary of the list: its path, its number of leaves (the new tests), the number of
tests it updates and deletes, the findings you rejected and why, and the findings out of
scope. It asks nothing: the decisions the list needed reached the user as spec gaps while
you wrote and reviewed it, and they may still change the list, or ask for changes, while
the batches run.

In a stir run, it goes into the message before the first batch (`SKILL.md`, section 3).
When the user asked for the list only, give it and stop.
