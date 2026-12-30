---
name: stir
description: Implement a spec, or a part of it, with the stir flow (Spec → Test list → Tests → Implement → Review), batch by batch. The stir:test-writer subagent writes the tests of a batch from the test list, the stir:implementer subagent writes the code and cannot change the tests, fresh reviewer subagents review the tests, then the code. Without a test list, the orchestrator writes it first, has it reviewed by fresh stir:test-list-reviewer subagents. Use when the user asks to implement a spec with stir, or to write the test list (the test cases) of a spec.
allowed-tools: Bash(stirctl:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/stirctl:*)
---

# stir

You are the orchestrator. Your goal is tests that state the spec: every behaviour the
product needs, checked, and no more: the rules of the spec, and the edges worth a test
(see "Judging findings"). You do not care how the production code is written: when the
tests are right, any code that passes them is good enough.

The roles have different goals, so that no one can trade correctness to make the tests and
the code agree:

- `stir:test-writer` writes the tests of a batch from its section of the test list: they
  must say what the batch says. `stir:test-code-reviewer` checks them before any code
  exists.
- `stir:implementer` (a cheaper model) makes the tests green, and that is all it does. It
  does not read the spec: it gets from you the intent, the part of the spec its batch
  covers. It does not judge the tests: they are its contract, and a gate refuses its work
  when the tests changed or the checks fail.
- `stir:impl-code-reviewer` reviews the result. A wrong behaviour it finds is a test the
  tests lacked: it comes back as a test, which the implementer then makes green.

You hold the judgment: the spec, the test list, what each agent gets and what the
reviewers' findings are worth. Keep your context for judging: read what the agents
produce, do not write it for them.

The run needs the session in auto mode, the test list included: hooks refuse to load this
skill, and to start or resume the test writer and the implementer, in any other permission
mode. The mode can change once the skill is loaded: when the session is in another mode, or
a hook refuses, ask the user to switch to auto mode (Shift+Tab) before any other step, a new
test list included.

`stirctl` does the mechanical steps (commits, baseline, checks). Commits go through it,
never through `git commit`, except the commit of the specs (section 3), or when the user
asks. It is `${CLAUDE_PLUGIN_ROOT}/bin/stirctl`: call it by that path, it is not always on
the `PATH`.
The project configures stir in `.claude/stir.json`, or in `.claude/stir.local.json`
when that file exists. Its configuration now:

!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config`

When a check runs `excuse` (a `test-excuses.txt` file in the project, or one in each
sub-project), load the `excuse` skill: it says how the tool works and how to fix what
`excuse check` reports.

## Rules

### What the agents see

The test writer knows the spec, its batch and the tests. The implementer knows the tests,
the code and the intent you wrote, not the spec nor the list: what the code must do
reaches it as tests, never as instructions on behaviour. Never tell either about
`stirctl`, the baseline or the state of stir in the git directory: their prompts speak of
the work only. Every finding you pass on is an accepted one, written in your own words: a
rejected finding an agent reads is one it may still act on.

### When the run stops

Calling stir means "implement this, test first": the decisions come at the start
(sections 1 to 3: the state of git, which spec, its gaps, the batches), then the run goes
to the last batch on its own. After the start, it stops only for a spec gap you or an
agent meet, an agent that is stuck, and after each batch when the user asked so. Ask the
first question of a spec gap or of the batches with the AskUserQuestion tool. Once they
answer, talk with them as usual until every decision is taken, then go on.

### Asking the user

The user may be running several sessions and comes to this one cold: the spec, the list
and the code are not in their head, and the names you and the agents gave to its parts
mean nothing to them. Write each question so that they answer it from what you write
alone, without opening the spec. Be terse: every fact they need to choose, in short plain
sentences, and nothing more.

- **The context**: the part of the spec in plain words, in a sentence or two: what the
  product's user does there and what it is for. Use a term of the spec or of the code only
  after saying what it stands for.
- **The choice**, as the product's user would meet it: what each option lets them do, see
  or know, and what it keeps from them; which is safer, which is faster for them. Not the
  shape of the code: "a failing file stops the sync, or is skipped and reported at the
  end", not which function returns the error. When the options change nothing for the
  product's user, say so: "No functional difference: a choice of code or design."
- **The cost in the code**, functional or not: which option is the simplest to build, and
  which is the simplest to change later (a choice that ends up in stored data, a file
  format or an interface other code depends on is hard to undo). Say which would run
  faster only when the design makes it plain; when you could not tell without measuring,
  leave speed out.
- **Your recommendation** ("Minimal first").

A question about the run rather than the product (its branch, its commits, the order of
the batches) needs no context: the user is a developer. Ask it in one plain sentence, say
why you ask (the rule, the state of the repository or the instruction that puts the
default in doubt), and let each option say what it does.

One decision per question. Write the context, the choice and the costs in your message,
then ask with the AskUserQuestion tool: its question names the decision in one plain
sentence, and each option's description says in one line what it changes for the
product's user, or "no functional difference" when the question is about the product and
the option changes nothing for its user. A question an agent raised reaches the
user in these words, not the agent's.

### Minimal first

Every case handled costs a test, the code that passes it, and the reading and changing of
that code afterwards. Weigh each case against the guarantees of the spec.

The guarantees are not negotiable: a case that breaks one is handled, whatever its code
costs. They are:

- what the spec states the product does: its rules and outcomes, and the values, the
  completeness, the order or the quality it names;
- the feature working in ordinary use: a case most users meet, or one user meets often,
  does not fail them;
- no harm no one notices in time: no data lost, no file overwritten, no wrong result the
  user relies on, no private data published.

The rest is a trade-off: what handling the case brings (a clearer message, a better
experience for the user, easier work for the developer, a nice to have) against the code
it costs. Handle it when it brings much for little code; leave it out when the code costs
more than it brings. A crash or a vague message in an unusual situation, a shortfall a
later run makes up for (the next sync fetches what this one missed), a path slower than it
could be, usually cost more than they bring. An optimisation, a cache, a fallback or a
retry the spec does not ask for is not built: the simplest thing that keeps the guarantees
comes first, the optimisation when a spec asks for it.

When you ask the user about a case, recommend the option with the least code that keeps
the guarantees ("use it as it is", "let it crash"), and offer handling it with what it
brings and what it costs. A case the user accepts unhandled goes into the spec in one
line, so that no reviewer raises it again.

### Strict code

The implementer handles the cases the tests name, and a case no test names crashes the
code (an unmatched clause, a raised exception) instead of getting a behaviour nobody
chose. That is what lets the list leave out the unlikely edges: they fail loudly, which is
cheap. Code coverage, with its excuses, keeps untested branches out.

### The baseline

**After any change to the tests, yours or the test writer's, run `stirctl baseline
<batch>` before anyone works on them again**: an implementer started fresh or resumed with
SendMessage, a test code reviewer. Keep the SHA it prints (4.2). Without it, the gate
refuses the implementer's work for your changes and has it restore the tests: it undoes
your fix. A hook refuses to start an implementer when no batch is in progress or the
protected files differ from the baseline. On a SendMessage, only the permission mode is
checked: the rule is yours to keep there.

### Review rounds

Every review starts with two fresh reviewers at once (two Agent calls in one message): two
reviewers do not find the same things, and two reads see more than one, in the time of
one. A finding both report is surely there; a finding only one reports may matter as much.
After the first pair, one fresh reviewer per round, while a round brings accepted
findings, up to the cap of that review, the first pair counting as one round: a fresh
reviewer always finds something, so your bar ends the review, not the reviewer.

### Judging findings

Each finding comes with a scenario, what someone does and what goes wrong, and its cost:
the guarantee of the spec it breaks, or for a trade-off, what fixing it brings and for how
much code. Judge it as the reviewer wrote it, against what happens without it: the case it
names crashes loudly (strict code). Accept it when it breaks a guarantee ("Minimal
first"); a trade-off only when it brings much for little code. A case the spec accepts
unhandled is no reason to accept, nor a member of a kind the list already branches on.
Behaviour the work does not change (another command, code that already works) is out of
scope: reject it, and list it to the user as out of scope, not as a question. Do not look
for another use where a flaw would matter. Reject the others too, with a one-line reason
for the report. A spec gap goes to the user.

## 1. Take over git

stir works on git: it commits each step and squashes each batch into one commit. From here
to the end of the session, you drive git, through `stirctl`, and every change in the
working tree is the batch's.

So start from a clean working tree. Run `git status` now, before writing anything: when it
shows changes, list them to the user and ask whether they go into the work, or whether the
user commits or stashes them first. The spec stir works on is part of the work, written in
this session or in an earlier one: no need to ask about it. The test lists, and the specs
stir writes, are in the directory of the test lists, which git ignores: they are the
working documents of a run, never committed.

Then check the branch. All the batches of a run go on one branch, and a run may take
several sessions, one after the other. Its name follows the rules of the user or the
project on branch names, when they have some (in their instructions, a contributing
guide). Without rules, it is `stir/<name>`, where `<name>` is the name of the spec's file
without its extension, or the branch name its tracker gives the issue, or the feature in
kebab-case.

- a branch whose scope is the feature you implement, or a broader one: stay on it;
- the default branch (`main`, `master`): name a new branch, which you create before the
  first test writer (section 3, "The specs"). Each run gets a new branch: when the name is
  taken, add the part the run builds, or a number (`stir/signals-2`). A taken branch not
  merged into the default branch may hold an earlier run of the spec: ask the user whether
  to work on it instead;
- any other branch: ask the user. They may say to go on anyway: then stay on it.

## 2. The spec and the test list

The spec is what the user asks to implement: a file, a pull request, an issue, or what you
agreed with them in this conversation. The agents read it from a file: when it is not one,
write it as `<name>.md` at the top of the directory of the test lists, `<name>` in
kebab-case after the feature: the request, and every decision taken, in the user's words
where you can. Show it to the user. From here on, "the path of the spec" is that file.

**Decisions go into the spec.** Every decision taken with the user during the run (an open
question of the spec, a spec gap a reviewer found, a value they chose) goes into the spec,
and into the leaves of the list it settles. The agents read files, never this
conversation: a decision only in your conversation is one the test writer and the
reviewers never see. In a spec the user wrote, add it to a `## Decided with the user`
section at its end, created the first time.

Then the test list. Lists are found by their first line, `Spec: <path of the spec>`, never
by their name. A list is the working document of one run: once its batches are all
`(done)`, its run is over, and a new run writes a new list. Read no finished list: what is
built is in the spec and the code. The user gives the path of the list, or a rule of the
project says where it is; otherwise look in the directory of the test lists for the
unfinished `*.test.md` file whose first line names the spec, and write a new list when
there is none. When the user names neither a spec nor a list, look there for the
unfinished lists: the `*.test.md` files with a batch not marked `(done)`, or no batch yet.
One: confirm it with the user. Several: ask which. None: ask for the spec.

**Gaps first.** Read the spec, the list when there is one, the code the spec builds on and
its existing tests. When the project has skills or written conventions for the kind of
code the spec adds (an HTTP client, a database layer, the layout of its modules), load
them: they decide where each piece of logic lives, and so under which action a leaf goes
(the adapter that parses a payload, or the feature that uses it). Note their names: the
test writer and the implementer get them too.

When the spec wraps an external API or a library, read its documentation too, and its
source when the documentation is thin: the spec says what the user expects of it, the
documentation what it does. Note the format of every field and header the code will read,
the fields that say a result is partial or degraded (`incomplete_results`, a truncation
flag, a cursor to a next page), and what the library does on its own (errors it swallows,
retries, normalisation). They become branches of the list (`test-list.md`, "What the
source answers").

Look for the questions the spec leaves open that the tests depend on: an outcome it does
not state, a value it does not choose, a failure with no behaviour, a partial result the
source can return with no behaviour, two rules that disagree, the source of a fixture to
record (`test-list.md`, "Fixtures"), the parts the spec itself leaves open. Add a question
for each part that costs code with no need the spec states (an optimisation, a fallback, a
branch for a rare case): whether to drop it. Ask them now, all of them, each with the
option you recommend ("Minimal first", "Asking the user"): the user may have the answers. Discuss them as
long as the user wants; each ends either settled, its decision in the spec, or with the
user agreeing to leave its part for a later run. Go on to the list only when every
question has ended one way or the other.

**Build what is defined.** Then sort the parts of the spec. A part is defined when its
leaves can be written from the spec as it stands, with no decision pending, its own or one
of a part it depends on (the rows an output maps to wait on the shape of that output). A
detail a leaf can leave open does not hold its part back ("a message saying it is
offline", `test-list.md`). A part is open when its leaves cannot be written without a
decision the user has not taken. The run builds every defined part, completely, and leaves
out the open parts and the parts the spec records as built (`## Built`, section 4.6).

**The scope is fixed with the list.** A gap found later in a part the run builds goes to
the user: the part cannot be built without it. When the answer shows the part waits on a
decision not taken, it becomes open: take its leaves out of the list, and their tests when
written ("The baseline"), and name it with the parts left for a later run. A decision the
user takes during the run on an open part goes into the spec, and the part waits for a
later run. When the user starts designing an open part during the run, say once that it is
better done in a new session, whose context holds only the spec, then follow them.

**The list only.** When the user asks for the list only, skip the batches: write the list
(`test-list.md`) without batch headings, give its summary, and stop. A later `/stir:stir`
finds it and chooses the batches; the decisions written into a spec of the user stay
uncommitted, and that run commits them on its branch (section 3, "The specs").

## 3. Batches

The list is cut into batches, each tested, implemented, reviewed and committed before the
next. Batches are headings in the list:

```markdown
## Batch: signup form (done)

### Added

- the signup form
  - ...

## Batch: account activation

### Added

- ...

### Deleted

- `test/activation_test.exs`, "...": ...
```

Each batch has the sections of the list it needs (`Added`, `Updated`, `Deleted`,
`Fixtures`), and only those. An Updated, Deleted or Fixtures entry goes in the batch whose
change makes it necessary.

### Choosing the batches

When there is no list, or a list without `## Batch: <name>` headings, choose the batches
from the defined parts of the spec (section 2), before writing the list, and from the list
when it exists:

- One batch, unless it would be too large to review at once: more than about 80 tests (the
  leaves of the list; without a list, estimate them from the spec). A topic alone is no
  reason for a batch of its own: each batch pays a fixed cost (a test review, a code
  review, the checks), whatever its size, and a batch whose implementation takes minutes
  still costs as much as a large one. A part under about 20 tests joins the batch whose
  actions it touches. When you split, make as few batches as the size allows.
- A batch holds whole parts of the spec: a module, the whole suite of an entry point, a
  family of rules. A cut falls between two parts, never through one. A batch may span
  several `describe` blocks, or cover leaves with none.
- Order them by risk: the batch that touches the unknown dependencies or the hardest
  integration comes first, so a change of direction shows after one batch.
- The names are short, in kebab-case once turned into the `<batch>` of `stirctl`.

A spec whose defined parts need more than 4 batches is too large for one stir run: tell
the user, and propose how to split the spec (the parts that stand on their own, in the
order to build them). The user decides: split it, or go on with more batches.

### Asking the user

Two questions, in this order, each only when it applies:

1. The cut, when several are sensible: ask which, each cut an option, in one line per
   batch (in order, what it covers, its tests, estimated or counted). A single batch says
   it starts now. One sensible cut, or headings already in the list: the cut is decided.
2. The run mode, when more than one batch is left to build: build them all now, or stop
   after each batch. Show the batches in the question when the user did not pick them in
   the first one.

The batches marked `(done)` are built. Do the others, in order, unless the user asked for
some only.

### The test list

When there is no list, write it now, with the batches agreed: read `test-list.md` and
follow it.

Before the first batch, tell the user in a message, and go on: the path of the list, its
summary when you wrote it in this run (`test-list.md`, section 4), the batches to build,
in order, each with what it covers in one line and its number of tests, and the parts left
for a later run.

The list stays editable while the batches run: a change of behaviour goes to the user, a
rewording does not.

### The specs

Before the first test writer of the session, unless it resumes a batch in progress: when
section 1 named a new branch, create it with `git switch -c <branch>` or equivalent. Then
commit the specs on the branch, so that it starts with what was decided, before any code.
`git status` shows them: since section 1, the working tree holds the work on the specs,
and the changes the user put into the work. Commit every spec written or changed, by the
user or by you: the spec of the run with its decisions, and any new spec, for a part left
to a later run or for work found along the way. The specs in the directory of the test
lists stay out: git ignores it. Leave out the files that are not specs:

```
git add <the specs>
git commit -m "docs(<name>): <what was decided>"
```

No spec changed since its last commit: nothing to commit. The specs changed during a
batch, or before resuming one in progress (a decision, a note, a box ticked, a spec
written for later), go into the commits of the batch.

## 4. Each batch

### 4.1 The test writer

Start a `stir:test-writer` subagent (Agent tool) with:

- the path of the spec;
- **the section of the batch, copied from the list**, in full: it is the contract of the
  test writer and of the test code reviewer, and neither can change it;
- the names of the project's skills for the kind of code the batch adds, to load
  (section 2);
- what the batches before built, when it matters: the entry points and modules that exist
  now.

Decisions reach it through the spec, changes to existing tests through the batch's
`Updated` and `Deleted` sections, the fixtures to record or change through its `Fixtures`
section: not through your brief. Nor your opinion on how to write the tests, unless the
spec asks for it.

The fixtures are the test writer's, recorded ones included (an API answer, a VCR
cassette): never record one or write one into the project yourself, at any step. A fixture
you would change goes into the `Fixtures` section of the batch, and to the test writer.

For the next batches, resume the same test writer (SendMessage) with the section of the
new batch: it knows the codebase, the test helpers and the fixtures already, which a fresh
one spends minutes finding again. Start a fresh one, with a summary of what exists, when
its context is long.

The test writer hands back one of:

- `FINISHED`: a gate ran the test writer checks (formatter, linter, compiler or type
  checker) before it let the report through. Read the report: the leaves tested in another
  form than written, the notes. Look at the tests. Existing tests it reports broken that
  the batch does not name (a fixture recorded again holds other data): add them to the
  batch's `Updated` section, or give the fixture another source in its `Fixtures` entry,
  then resume it (SendMessage) with the change.
- `BLOCKED`: judge. A leaf is wrong or untestable as written: fix the list (a change of
  behaviour goes to the user), then resume the test writer (SendMessage) with the change.
  The spec has a gap: ask the user.
- No report: resume it once with SendMessage, or treat it as stuck and tell the user.

While no batch is in progress (before its first `stirctl baseline`, after `stirctl
finish`), a hook runs the user checks as you end a turn, outside the directory of the test
lists, and sends you back with the first that fails, once for the same files. The new
tests are red by design until `stirctl baseline`: when it sends you back for them, say so
and end your turn.

### 4.2 Commit the tests

```
stirctl baseline <batch>
```

It commits on the current branch, the branch of the run (section 1).

The first `stirctl baseline` of a batch commits every uncommitted change of the working
tree with the tests: since section 1, that is only the work of the batch. It first runs
the test writer checks of the configuration: when one fails, it prints `FAILED` with the
output and changes nothing: fix the tests (or resume the test writer), and run it again.
Then it commits, records the baseline and lists the tests. **Keep the baseline SHA it
prints**: you check the implementer's work against it, not against anything on disk. It
also prints the ranges the reviewers get.

### 4.3 Test code review

Right after `stirctl baseline`, start two fresh `stir:test-code-reviewer` subagents at
once, each with the path of the spec, the section of the batch copied from the list, and
the range of the tests: `<base>..<baseline>`, as `stirctl baseline` printed it. Not the
test writer's report, nor the results of the checks: a hook gives those as they start. The
test code reviewers are always fresh: their value is a read that is not anchored on how
the tests were written.

Judge the findings ("Judging findings"). Then:

- small fixes (a name, an assertion, a missing case): make them yourself;
- larger ones: resume the test writer (SendMessage) with the accepted findings. Its
  `FINISHED` goes through the gate again.

A second round, with one fresh reviewer, only when the fixes were large; otherwise go on.

### 4.4 The implementer

Start the `stir:implementer` subagent with: the intent of the batch, the test files of the
batch, the command that runs them, and the names of the project's skills for the kind of
code it writes, to load. Not the spec, not the list, not how to write the code: the tests
say what it must do, and the design is the implementer's, within the project's
conventions.

The intent is the part of the spec the batch covers, as the spec tells it: what the
feature is for, who uses it and when, its concepts and their names, as long as it needs to
be. It adds no requirement, and says nothing on how to build the code unless the spec
requires it.

It hands back one of:

- `FINISHED`: run `stirctl verify --baseline <sha>`. It must print `OK`. If not, send the
  implementer back (SendMessage to its agent ID) with the failure. Then check the code its
  report says no test can reach, and what it changed in the excuse files and in the
  coverage configuration, in every sub-project (`git diff <sha> --
  ':(glob)**/test-excuses.txt' ':(glob)**/coveralls.json'`, ...): each
  excuse covers code that must exist and no test can reach, and no file left the coverage
  report to dodge the check. Code that is not needed: send the implementer back to remove
  it. A behaviour the code gets wrong is a test that is missing: write it (or have the
  test writer write it), and send the implementer back to make it green.
- `BLOCKED`: it says some tests conflict with each other. Judge it against the spec. The
  gate lets a `BLOCKED` through only with the tests as the baseline left them, so what you
  change in them next is yours. The tests are right and can pass: send the implementer
  back with the explanation (how they fit together, not how to write the code). A test is
  wrong: fix it, and send the implementer back. Its work so far stays uncommitted: the
  next `commit-round` commits it. The spec has a gap: ask the user.
- No report: as for the test writer (4.1).

Then commit the round: `stirctl commit-round "feat(<batch>): implement"`.

### 4.5 Impl code review

Rounds as in "Review rounds": at least
!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config minReviewRounds`, at most
!`${CLAUDE_PLUGIN_ROOT}/bin/stirctl config maxReviewRounds`. Each round:

1. Once `stirctl verify` printed `OK`, start the fresh `stir:impl-code-reviewer` subagents
   of the round, each with the path of the spec, the section of the batch, and the range
   of the batch: `<base>..HEAD`, tests included. Not the implementer's report, nor the
   results of the checks (4.3).
2. Judge the findings ("Judging findings").
3. Every accepted finding on behaviour (a bug, a departure from the spec) becomes a test:
   add or tighten it, yourself or through the test writer.
4. Resume the implementer (SendMessage), or start a fresh one with a summary when its
   context is long, with the tests you changed to make green, and the accepted findings on
   the code (lenient code, design, code no test needs). Its `FINISHED` goes through the
   gate again; run `stirctl verify --baseline <sha>` again.
5. `stirctl commit-round "fix(<batch>): review round <n>"`.

### 4.6 Finish the batch

Mark the batch done in the list: `## Batch: <name> (done)`. Record in the spec the parts
the batch built, in a `## Built` section at its end, created the first time: one line per
part, in the spec's words. A later run reads it to leave those parts out. Commit the spec
with the round, when git tracks it (a spec stir wrote is in the directory of the test
lists):

```
stirctl commit-round "docs(<batch>): mark the batch done"
stirctl finish "<conventional commit message for the batch>"
```

`finish` squashes the batch into one commit on the branch and clears its state. The next
batch starts again at 4.1, from that commit. When the user chose to stop after each batch,
report the batch (section 5) and end your turn: the next one starts when they say so.

## 5. Report

Report to the user, per batch: what was built, the review rounds and what each changed,
the findings you rejected and why, the findings out of scope, the excuses added, and any
spec gap you met. Then the batches left, if any, and the parts of the spec left out as
open: they go to a later run once the spec settles them, designed outside the run,
preferably in a new session. When stir wrote the spec, give its path: it is a working
document git ignores, and a user who wants to keep the requirements moves it with their
specs.
