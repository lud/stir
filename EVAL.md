# Evaluating stir on a real spec

How we run the whole flow on a real project to measure it, what the runs so far showed, and
what is left to try. Unit tests (`just test`) stay the first way to check `stirctl`; a live
run is for the prompts, the timings and the flow as a whole.

This is a living document, updated as we work on the system:

- Each run, and each replay, gets its own section, written when it ends: the plugin commit
  and the config it ran with, its timings, its findings. That section is a record: later
  changes do not rewrite it.
- A change made to address a finding is noted under "Decisions", with its commit and the
  run that will measure it.
- "Next" holds what is left to try, in order. An item leaves it when it becomes a decision
  or is dropped, with the reason in "Decisions".

## The test bed

- **Project**: `~/src/aoc`, an Elixir library (Mix, ExUnit, excoveralls with `excuse`,
  `mix libdev.check` with dialyzer).
- **Spec**: `~/specs/aoc-fetch-puzzle.md`, outside the repository: a `mix aoc.fetch_puzzle`
  task, a `mix aoc.fetch_input` task, changes to `mix aoc.create`, error handling, Markdown
  conversion of the puzzle page, README updates. It ends with a "Decisions" section: the
  answers given to the spec questions of the first run. It is far more specific than the
  specs the user usually gives (often a conversation, no file): it was written from a
  first exploration of the stir flow, and lists error reasons, messages and cases "for
  example". Part of a list's size comes from it; when an agent points at the spec, that
  may well be right.
- **Starting point**: `main` at `ca93f2c` ("chore: Setup test excuses"). Every run starts
  from there, so the timings compare.
- **Branches**: branches in `~/src/aoc` are fine, pushing them too; never push its `main`.
  - `stir/fetch-puzzle-test-1` (on GitHub): the first run, complete.
  - `stir/fetch-puzzle` (local only): the second run, interrupted in batch 3.

## Second test bed: mutex FIFO

- **Project**: a copy of `lud/mutex` at `1c09d42`, in `~/src/_tmp/mutex-fifo`: a fresh
  repository whose only commit is that snapshot, no remote, so no later history to find.
  Elixir, 64 tests before the feature.
- **Feature**: `fdfcd0b`, grant released keys to waiting processes in FIFO order (`lib`
  +79/−65, tests +181/−6, 5 new tests). Pure behaviour and concurrency, no list of errors.
- **Spec**: `~/specs/mutex-fifo.md`, three paragraphs as the user would get from a
  conversation, written from the code before the feature and the names of its tests.
- **Setup** (`/stir:setup`, 2026-12-07, about 5 min): `excuse` set up (excoveralls,
  `coveralls.json`, `test-excuses.txt` with the 8 uncovered blocks of the existing code
  excused as a baseline); test writer checks: format, credo, test files loading;
  `test/**` protected; default rounds. Committed as `05bb312`. Then, at the user's request,
  the implementer checks became `excuse check --run-coverage`, compile with warnings as
  errors, and `mix libdev.check`, with `test`, `docs_check` and `hex_audit` turned off in a
  `.libdev.exs` (libdev 0.3.4 has no `--skip`; hex audit fails on a yaml_elixir advisory)
  (`4aa75d3`, on `main` before the orchestrator branched).
- Sessions must run under `~/src`: `~/src/.envrc` sets `CLAUDE_CONFIG_DIR`, and a herdr
  session under `~/wttj` runs on another account.
- Run 5's copy: `~/src/_tmp/mutex-run5`, a new repository with the same two commits (the
  snapshot, then run 4's setup applied as one commit, `72f786e`); one branch, no remote.
  Every configured check passes on it. Run 4's copy is archived as
  `~/src/_tmp/run4-mutex-copy.tar.gz` (without `deps`, `_build`, `cover`), its directory
  removed so that no session finds run 4's list. The real `~/src/mutex` still holds the
  original feature: a session could find it, nothing to do about that.

## Third test bed: mutex, remove metadata (a refactor)

- **Project**: a copy of `lud/mutex` at `68330ad` (2024-09), in `~/src/_tmp/mutex-meta`: a
  fresh repository, the snapshot as its first commit, no remote. 30 tests.
- **Change**: `500125c`, "feat!: Removed mutex metadata": the `:meta` option,
  `Mutex.get_meta/1`, the `meta` field of `Mutex.Lock` and `Mutex.Lock.get_meta/1` go.
  `lib` +16/−46, tests +6/−66: one test deleted ("mutex can hold metadata"), about five
  setups and the `%Lock{meta: …}` assertions updated. Mostly Deleted and Updated, no new
  behaviour: the cheap check of those sections before a larger refactor.
- **Spec**: `~/specs/mutex-remove-meta.md`, three paragraphs. On purpose, it says nothing
  about the tests: finding them is what the run checks.
- **Setup** (by hand, `7e92024`): libdev and excoveralls added (the old lock was too far
  behind for libdev: all dev and test deps unlocked, the project has no runtime deps);
  `excuse` with the 5 uncovered blocks of the old code excused as a baseline; run 5's
  `.libdev.exs` and `.claude/stir.json`. Four baseline fixes so the checks pass on the old
  code, behaviour unchanged: a guard `keys != []` for `length(keys) > 0`, a `TODO` comment
  removed, 4 unused `require Logger` removed from tests, `ExUnit` in dialyzer's PLT.

## Fourth test bed: jsv, error levels in args (a larger refactor)

- **Project**: a copy of `lud/jsv` at `96780ef`, in `~/src/_tmp/jsv-levels`: a fresh
  repository, the snapshot as its first commit, no remote. 8,426 tests (the JSON Schema
  Test Suite included), 14 s, mostly async.
- **Change**: `bdb7080`, PR #167, "Set error levels in args and report false subschemas on
  the child": errors take an integer `level` in their args; the per-child errors of the
  array and object keywords carry `level: 5`; when their subschema is `false`, the
  `boolean_schema` error on the child is the cause, at level 10, with the specific
  message, and the parent's `boolean_schema_false` arg goes; a new `:error_formatter`
  option of `JSV.Builder.build_sub!/4`; deprecations. `lib` +193/−176 (7 files), tests
  +65/−64: 4 tests change expectation and name, 1 deleted, 1 added.
- **Spec**: `~/specs/jsv-error-levels.md`, three paragraphs condensed from the PR
  description, which is in the user's words; more precise than the mutex specs (options,
  args, levels), as a refactor of an error system is. Nothing about tests.
- **Setup** (by hand, `d3891ad`): jsv already uses libdev; added excoveralls, `excuse`
  with the 158 uncovered blocks of the existing code excused as a baseline, run 5's
  `.libdev.exs` and `.claude/stir.json`. Every check passes; times: `credo --all --strict`
  51 s (the generated test suite), coverage 23 s, `libdev.check` 22 s with a warm PLT
  (151 s cold).

## What stir relies on

What the changes below must keep true, and the yardstick for what the tests owe:

- **The tests are the implementer's contract.** It never reads the spec (lengthy, and it
  would handle what the spec mentions but does not ask for). It gets the tests and a few
  sentences of intent, and makes the tests green.
- **Strict code: let it crash.** The code handles the cases the tests name and nothing
  else. In Elixir, function heads and `case` branches match the expected shapes only: no
  wildcard clause, no catch-all error branch nobody tests. Where the language demands
  exhaustive handling (Rust), the other arms fail; elsewhere, unknown states raise. A case
  nobody named fails loudly instead of getting a behaviour nobody chose.
- **`excuse` enforces it.** [`excuse`](https://github.com/lud/excuse-cli) checks the
  coverage report against `test-excuses.txt`: every uncovered line must be listed there
  with a reason, or the implementer's checks fail. A catch-all branch no test reaches is
  uncovered code: the implementer must remove it or justify it, and the orchestrator reads
  each excuse. Coverage cannot see leniency inside covered lines (a default value, a broad
  `rescue`): the impl code reviewer reports that.
- **What the tests owe.** The rules of the spec, and the edges likely in real use or costly
  when wrong (data lost, a file overwritten, a wrong result with no error). The unlikely
  and cheap edges stay out: strict code makes them fail loudly. The test bed is the
  yardstick: a developer writes this spec's feature in under an hour, without covering
  every edge, and does a decent job.

## Running it

1. `just install` in this repository: the plugin is installed globally, from a `directory`
   marketplace, and the sessions load its skills, agents and `stirctl` from this checkout
   (run 8). Never run it, nor edit the checkout, while a live run is going.
2. In `~/src/aoc`, create the branch from `ca93f2c`: `git switch -c stir/fetch-puzzle ca93f2c`.
3. Drive Claude Code with herdr (the `herdr` skill), from this session:
   - `herdr workspace create --cwd /home/lud/src/aoc --label stir-aoc --no-focus`, then
     `herdr agent start <name> --kind claude --pane <pane> -- --permission-mode auto`.
   - A setup session: `/stir:setup`, plus a request to migrate the hooks that would run on
     the orchestrator (there are none in aoc). Answer its questions as the user would,
     commit its `.claude/stir.json` on the branch, then `/exit`.
   - A fresh session for the orchestrator: `/stir:stir ~/specs/aoc-fetch-puzzle.md`. With
     no test list, it writes one with `stir:cases` in `context/tests/fetch-puzzle.md`.
   - Prompt with `herdr agent prompt <name> "<text>" --wait`, read with `herdr agent read
     <name> --source visible`. Questions show as `agent_status: blocked`: read the
     screen, answer with `herdr agent send-keys <name> enter` (or `down enter`), and
     submit the review screen with one more `enter` after a pause.
   - Wait in the background with `herdr agent wait <name> --until blocked --until done
     --timeout 3600000`: it returns when the orchestrator asks something or ends. It times
     out after an hour while the orchestrator still works: start it again.
4. Answer the spec questions with the recommended option unless it clearly contradicts the
   spec. The test bed is not the product: the point is the flow.

Pitfalls when driving a session:

- When a subagent was resumed or viewed, the session's view can stay on it ("Message
  @stir:implementer…" in the prompt box): a prompt then resumes that subagent. Check the
  screen; `down`, then `enter` on `main`, brings the view back.
- Asking a session to recall what weighed in its decisions is flagged by the safeguards as
  a request for its reasoning (`reasoning_extraction`), and the session must be rewound
  (double `escape`, pick the message, "Restore conversation"). Ask for an analysis of the
  texts instead: apply the rule to these findings now, quote the words that decide, propose
  a rewording.

## Inspecting a run

The transcripts are in `~/.claude_lud/projects/-home-lud-src-aoc/`:

- `<session>.jsonl`: the orchestrator. The session ID shows in `herdr agent get <name>`.
- `<session>/subagents/agent-*.jsonl` and `.meta.json`: one per subagent, with its
  `agentType` and `description`. A resumed agent appends to the same file, so its first
  and last timestamps include the time it sat idle between resumes.
- The timestamps are UTC.

Useful extractions (`jq`):

- Each subagent's span: the first and last `.timestamp` of its file.
- Tool time against model time: pair each assistant `tool_use` with the next `user`
  entry (the tool result); the gaps between assistant entries are model time.
- Output tokens: the sum of `.message.usage.output_tokens` over the assistant entries.
  Compare it with what the agent wrote (its report, the `content` of its `Write` and
  `Edit` calls): the difference is reasoning.
- A reviewer's report: the `input.message` of its `SubagentHandback` call.
- Which commands an agent ran: the `input.command` of its `Bash` calls.

In the project, `.git/stir/hooks.log` records every hook decision (gate, launch, guard,
stop reminder, review context): which agent handed back, whether the gate let it through.
Move it aside before a new run. The `git log` of the branch gives one commit per batch, with
its time.

## Replaying one agent

To measure a change to one agent, replay it on the inputs of an earlier run, without an
orchestrator: a few minutes, and only that change differs.

1. A detached worktree of `~/src/aoc` at the commit the agent saw, in
   `~/wttj/src/_tmp/`. Add the files the run had uncommitted at that point (the draft list
   is the `content` of the orchestrator's `Write`), and for agents that run the tests copy
   `deps/` and run `MIX_ENV=test mix compile` first.
2. Its prompt: the first `user` entry of its transcript, with the paths moved to the
   worktree. Hook context (the checks' results) is in the `hook_additional_context`
   attachment: append it to the prompt, the hook finds no saved checks in the worktree.
3. `claude -p --permission-mode auto --add-dir /home/lud/specs` in the worktree, asking it to
   start the agent with that prompt, verbatim, and to do nothing else. Run two at once:
   one sample says little.
4. Another variant of the agent (another effort, other tools): a copy of its file in the
   worktree's `.claude/agents/` under another name.

The transcripts land in `~/.claude_lud/projects/-home-lud-wttj-src--tmp-<worktree>/`.

## Run 1 (2026-12-04, `stir/fetch-puzzle-test-1`)

Prompts before the changes of `ac9b9bb`. `.claude/stir.json` written by hand, without
`/stir:setup`: implementer checks `excuse check --run-coverage`, `mix format
--check-formatted`, `mix credo --strict`; 1 to 3 review rounds.

- Test list: 159 lines, **6 review rounds, 14 min**, still finding gaps when it stopped
  (no cap then).
- **7 batches, 1 h 34**, one commit each, 363 tests, every check green.
  Per batch: 25, 13, 8, 9, 10 min for the first five; about 10 min of fixed cost each.
- Findings:
  - The list review did not converge: fixes created the next gaps (the same set of cases
    copied in several lines), the reviewer had no bar for a gap, every round padded.
  - Batches too small: a batch whose implementation took under a minute still cost 10.
  - Red tests were slow (68 s a run, Req retries with backoff on the stubs), and the test
    writer and the test code reviewer ran them 4 times each, with a different `grep`.
  - The test code reviewer copied the repository and wrote wrong implementations to prove
    tests vacuous.
  - The orchestrator added a line of behaviour to the list itself (nested Markdown lists),
    which belongs to the user.
  - Dialyzer never ran: the hand-written config left out `mix libdev.check`. On the
    finished branch it finds a pattern that can no longer match (`lib/aoc.ex:63`,
    `{:error, :nofile}`), and the tests fail with warnings as errors (`test/support/*.exs`
    outside the `test_load_filters`).

## Run 2 (2026-12-04, local `stir/fetch-puzzle`)

Plugin at `ac9b9bb`. Config from `/stir:setup`: implementer checks `excuse check
--run-coverage` and `mix libdev.check --skip test --skip docs_check`; test writer checks
format, credo and `mix test --exclude test --warnings-as-errors`; 2 to 5 review rounds
(defaults, against 1 to 3 in run 1).

- Test list: **3 rounds (the cap), 10 min**, in `context/tests/fetch-puzzle.md`.
- **3 batches**, confirmed with the user, with their line counts (46, 42, 32).
- Batch 1, `api-and-conversion`: **22 min** (run 1 took 38 for the same ground in two
  batches). Batch 2, `puzzle-tasks`: **25 min**, 3 code review rounds. Batch 3 interrupted
  (machine shut down) while its fresh test writer was thinking: its working tree change is
  uncommitted.
- A behaviour change found in code review (`:enetunreach` and `:ehostunreach` as
  `:offline`) went to the user, as it should.
- Findings:
  - **The time is reasoning, not tools.** Each test list reviewer produced about 28,000
    output tokens for a report of about 1,500: some 26,000 tokens of reasoning, 2 min a
    round, with 3 or 4 Bash calls and 2 Reads. The test writer produced 246,000 output
    tokens for 55,000 characters of tests (about 14,000 tokens): about 94 % reasoning.
    Its tool calls took 87 s in all, its red runs about 5 s each. Every agent ran at the
    session's high effort.
  - The third list review still had value: a line contradicting the spec (halting after a
    failed puzzle download with a Part One file local) and Part Two detection on the saved
    Markdown. But three of its findings were sentences the spec states word for word, missed
    by the first draft, and the others were nits and a cosmetic question. The orchestrator
    applied nearly every finding, nits included, and each applied nit is new wording for
    the next reviewer.

## Replay 1: reviewer effort (2026-12-06)

Plugin at `988056a`. The test list reviewer on round 1's draft list of run 2, the test code
reviewer on batch 1's tests of run 2 (`cfc677e`). Two replays at `effort: medium`, two at
`effort: high` (the run 2 prompts, a copy of the agent), plus run 2's own review (high, the
session's effort). The list reviewer had no Bash in all four replays.

| Agent | Effort | Output tokens | Time |
| --- | --- | --- | --- |
| list reviewer | high (run 2, with Bash) | 27,900 | 2 min 13 |
| list reviewer | high | 21,700 / 27,000 | 1 min 41 / 2 min 04 |
| list reviewer | medium | 10,800 / 14,300 | 0 min 51 / 1 min 07 |
| test code reviewer | high (run 2) | 30,700 | 2 min 41 |
| test code reviewer | high | 34,100 / 30,200 | 2 min 28 / 2 min 29 |
| test code reviewer | medium | 24,800 / 20,200 | 2 min 05 / 1 min 48 |

Findings, the three high reviews against the two medium:

- List reviewer: all five found `em` inside `pre` and the Part Two notice copied and
  already differing. Only the high reviews found the transport errors outside the three
  named (3 of 3, medium 0 of 2), exceptions raised during a request (2 of 3), inline
  conversion in list items (2 of 3), the separator between blocks (3 of 3). Only one high
  review, against both medium, found a missing cookie breaking a command that needs no
  request.
- Test code reviewer: only the high reviews found that the "no `inspect`" test lets an
  inspect of a wrapped term through (3 of 3, medium 0 of 2), and that `config/test.exs`,
  outside the protected paths, lets the implementer turn retries off for the tests only
  (2 of 3). Run 2's best finding, that the test names in the `tmp_dir` path satisfy the
  message assertions, came from one high review out of three: high varies too.
- The list reviewer without Bash found as much as with it.

Medium saves about a minute per list review round and 40 s per test code review: 3 to 5
min over run 2, which took over an hour. It loses gaps that high finds every time.

## Run 3 (2026-12-06, local `stir/fetch-puzzle-3`)

Plugin at `47a0f95` (proportionate tests, strict code, two reviewers in parallel, intent
for the implementer). Run 2's config (`0652058`) without its round keys, so `minReviewRounds`
was 1. Orchestrator session `9f61d8cf-49b7-43c4-bebf-eb4f8d028ca1`.

- **54 min in all** (22:31 to 23:25 UTC), every check green, 2 commits.
- Test list: draft of 148 lines, **160 once settled** (run 2: 239), **3 rounds (the cap),
  9 min**: a pair in parallel (1.4 and 1.7 min), then two single rounds (1.9 and 1.4 min).
  Each review is 18,000 to 29,000 output tokens; the reads take seconds.
- **2 batches**: the orchestrator proposed 3 (a 17-line docs batch); the user merged it.
  `api-and-conversion` 18 min, `commands` 27 min.
- **334 lines of `lib` against 2,234 lines of tests**: the ratio of run 2 (about 1 to 7),
  for the whole spec this time. 442 new tests (530 in the suite).
- Test writer: 103,000 + 180,000 output tokens, 7.7 and about 12 min. Implementer: 1.5 and
  6 min. Test code reviewers of batch 2: 54,000 and 63,000 tokens each.
- Excuses: one new (a Windows branch); the pre-existing ranges narrowed.
- Findings:
  - The orchestrator first proposed to reuse run 2's list, found on another branch.
  - **The judging bar did not bite**: every list finding accepted, none rejected. Accepted:
    "any other transport error gives `:offline`", "every HTTP status gets a message (403,
    408, 429…)", "both commands create the input `.gitignore`". Code review did reject
    some (a cosmetic double message, `--help` of the alias).
  - **Code access brought scope creep**: round 2 read `aoc.run.ex` and `input.ex`, and
    asked whether `mix aoc.run`, outside the spec, should print the explicit messages.
  - **The sets multiply the tests**: by the orchestrator's count from the trace, about 380
    of the 442 tests (85 %) come from lines applying "for each" over the error sets (12 to
    14 members), where every member gives the same outcome at command level.
  - Errors by cause: the list gives each kind of failure its own reason and message. The
    spec allows three outcomes (success, an authentication problem, any other failure
    relaying the underlying message): about 80 to 100 tests instead of about 440. The
    spec's "for example" lists were read as requirements.
  - The implementer's brief of batch 2 had "Notes on the current code": facts (generated
    README, `just readme`, stubs) and design orders ("share `ensure_gitignore/0` rather
    than copying it"). Accepted for now: the advice is sound and saves context.
  - The `stir:cases` skill's own example of a set is "the download errors … for each
    download error": the test bed's domain, and the very pattern that multiplied the
    tests. Its examples need to be domain-neutral.
- After the run, the orchestrator analysed its instructions against these findings (asked
  as an analysis of the texts). Its reading and proposals:
  - The judging rule: "likely" has no reference point, and every reviewer scenario sounds
    real; "costly" is not weighed against the strict-code default, a loud crash; a rule
    over an open set ("every error") is not told apart from its members; nothing puts
    existing behaviour or another command out of scope, and "a spec gap goes to the user"
    turns scope creep into a question with a recommended yes. Proposed: weigh each finding
    against the crash it would otherwise be; accept only ordinary use, or a silent or
    destructive failure; members of an open set are not findings; behaviour the work does
    not change is out of scope, listed to the user as such.
  - Sets: name the kinds whose outcomes differ; a line over a set means one test per kind,
    with any member; "each member" only where the outcome depends on the member.
  - The brief: facts the implementer would spend time finding, stated as what exists and
    what it does, never as instructions on the new code.
  - Batches: split for size (over about 120 to 150 lines), never for topic; a group under
    about 40 lines is never its own batch.

## Replay 2: the list as a tree, a reviewer without tools (2026-12-07)

Plugin at `5af3c9b` (the list as a tree whose leaves are the tests, the reworded judging
rule). In the replay worktree at `ca93f2c`, headless:

- **Two drafts** of the list with the new `stir:cases`, draft only, the spec's Decisions
  taken as the user's answers: **84 and 59 leaves**, so 84 and 59 tests, against 442 in
  run 3. 132 s and 162 s, 13,700 and 16,800 output tokens. Both test each error and its
  message once, on the request; draft 2 gives each command one "fails, whatever the
  reason" leaf, and keeps the logged-out page as its own branch where the user acts
  differently (renews the cookie).
- **Four reviews of draft 2** with the new list reviewer: two with Read, Glob and Grep
  (the paths in the prompt), two with no tools (`tools: []`, the spec and the list in the
  prompt).

| Reviewer | Output tokens | Time |
| --- | --- | --- |
| with tools | 19,700 / 21,200 | 1 min 34 / 1 min 42 |
| no tools | 16,200 / 12,600 | 1 min 15 / 1 min 00 |

- No scope creep in any of the four: no finding about another command or code that
  already works. The reviewer with tools read the code once to check that a leaf was not
  an invention (the cookie trimmed, the user agent), and reported nothing from it.
- **Most findings now shrink the list**: all four propose merging `mix aoc.fetch` into
  `mix aoc.fetch_input` (−3 leaves) and three the logged-out leaves into "fails, whatever
  the reason" (−2). The others: a leaf where the warning after a failed input download is
  unclear (both reviewers without tools, neither with), the Part Two notice after a failed
  refresh stated in one leaf only, the logged-out page under `aoc.create` (with tools),
  `em` inside `pre` as AoC writes its examples (one reviewer with tools, from knowing the
  site, not from the code).
- Without tools: as good, a quarter faster, and it cannot wander into the code.

## Replay 3: the test writer on a tree list (2026-12-07)

Plugin at `5af3c9b`. The test writer on replay 2's draft 2 (59 leaves) as one batch, in a
worktree at run 3's config commit (`f940b5b`), with the brief run 3's orchestrator gave.

- **59 tests, one per leaf**, as asked; 57 red, 2 passing on the stubs (explained).
- But the cost barely moved: **211,000 output tokens, 17 min** (run 3, two batches:
  283,000 tokens, about 20 min). 62 tool calls, 11 runs of `mix test`.
- Test lines: 921 in the test files and 460 of support and fixtures, against 1,350 and 708
  in run 3. Eight times fewer tests, a third fewer lines: each test now sets up a whole
  command run and compares whole files, and the harness is a fixed cost.
- Where the work goes, from its report: building the harness (a test case with a fresh
  HOME and cwd per test, a test shell whose halt throws, the `Req.Test` seam with recorded
  requests, the CliMate quirks, fixtures in the real AoC layout), and settling what each
  leaf means in a test (open wordings matched by keyword, what "explicit message" checks).
  aoc had almost no tests (one doctest): every run builds its harness from nothing, which a
  project with tests would not pay each time.
- It removed production code in its stubs (`get_http`, `headers`, `read_cookie!`, the
  user agent) so that red runs would not make real requests: beyond "only what the tests
  need to load".

## Run 4 (2026-12-07, mutex FIFO, `~/src/_tmp/mutex-fifo`, branch `stir/mutex-fifo`)

Plugin at `5af3c9b` (the list as a tree, the reworded judging rule, two reviewers in
parallel). Config of the second test bed, with `mix libdev.check`. Orchestrator session
`a68a07a7-0ede-4228-ba68-93a40a498935`. The user's answers took seconds (two stops).

- **43 min in all** (00:38:20 to 01:21:20 UTC), one batch, one commit (`0094cc4`), 85
  tests green, every check green, no excuse added.
- Timeline:

| Step | Span | Minutes |
| --- | --- | --- |
| Test list: draft, a pair of reviewers, two more rounds (3, the cap) | 00:38–00:46 | 7.8 |
| Test writer | 00:46–00:58 | 12.1 |
| Test review (pair), fixes by the test writer | 00:58–01:04 | 5.6 |
| Implementer | 01:04–01:05 | 1.4 |
| Code review round 1 (pair): 4 tests added or tightened, implementer | 01:05–01:11 | 6.1 |
| Round 2: a design finding (every death scanned every key) | 01:11–01:14 | 2.9 |
| Round 3: `give_away` to a waiting heir, asked to the user, one test | 01:14–01:18 | 4.0 |
| Round 4: nothing accepted, finish | 01:18–01:21 | 2.4 |

- **List: 23 leaves, 25 after the reviews; 25 tests, one per leaf.** The real feature had
  5 tests (`fdfcd0b`).
- Code: `lib` +119/−84 (real: +79/−65). Tests: +613/−172, a new 551-line test file and
  73 lines of helpers (real: +181/−6). About 5 lines of tests per line of code (real:
  about 2).
- Output tokens: test writer 159,000 (with its resumes), implementer 28,000, list
  reviewers 16,000 to 29,000 each, test code reviewers 39,000 and 51,000, impl code
  reviewers 22,000 to 27,000.
- Findings:
  - The tree held on a spec with no list of errors: the leaves are races and orders
    (timeouts against the handover, deaths before and after the grant, `await_all`,
    every way a key is freed), each checked once.
  - **The code review found real bugs**: round 1 (both reviewers) an `await` timing out on
    a key the caller already owned released it, so two processes could think they held
    it; dead waiters stayed in line and were briefly handed the key. Round 3 a hang:
    `give_away` to a process waiting in the key's line. The judging rule rejected an
    out-of-scope leak that predates the work, a test for a case another covers, and a
    small duplication.
  - **Existing tests deleted without the list saying so**: 4 tests of
    `waiter_guarantees_test.exs` (142 lines), "covered by the new ones", and a test helper
    rewritten to stop reading the mutex's state. Sound, but the list has no leaf for a
    change or a deletion: the user wants those explicit (see "A change to existing
    behaviour" in Next).
  - The test writer is again the largest cost: 12 min and 159,000 tokens for 25 tests,
    against 1.4 min for the implementer.
  - The orchestrator asked about the doc of `await/3`, which the change makes wrong, and
    went one passage beyond the user's "nothing else" because it was false too; it asked
    the user afterwards.
- **Against the original feature** (each suite run on the other implementation): the
  original's 5 tests pass on run 4's code; 22 of run 4's 25 pass on the original code. The
  3 that fail are real gaps of the original: `give_away` to a waiting heir hangs; a
  timed-out `await` on a key its caller already owns releases it (the cancel matches the
  pid only); a dead waiter is briefly granted the key (no monitor on waiters), which the
  original accepts by design. Run 4's code is more to keep in sync (monitors, two more
  maps, a reference per wait), merges the two wait paths and fixes the doc; its timeout
  `catch` is broader than the original's. Its tests stop reading the mutex's internal
  state and check that no stray message reaches a waiter, but have very long names and 10
  places that force an order by pausing the mutex or sleeping. Verdict: run 4 is the more
  correct, the original the simpler and proportionate, at about 1.5 times the code and 3
  times the tests.

## Run 8 (2026-12-15, mutex remove metadata, `~/src/_tmp/mutex-meta`, a short check)

Plugin at `cad1390`: spec gaps and batches asked at the start then the run goes on its own,
stops only for decisions (AskUserQuestion), decisions written into the spec, the test list
guide moved into the stir skill (`test-list.md`), user checks, `libdev.check --tool-output
failures`. A short run after those changes, on the third test bed. Orchestrator session
`d657b941-9611-4213-9918-09be50e49980`.

- **The copy rebuilt**: run 6's copy was removed. The snapshot of `68330ad`, then a commit
  with libdev, excoveralls, `coveralls.json`, `plt_add_apps: [:ex_unit]`, every dep
  unlocked and the four baseline fixes of the third test bed; this time the stir config
  from `/stir:setup` (`a2c2665`).
- **Setup: 4 min**, one form of four questions, each answered with the recommended or run
  6's option: `excuse` with the 7 uncovered lines excused as a baseline; `mix compile
  --warnings-as-errors` and `mix libdev.check --tool-output failures --skip test --skip
  hex_audit --skip docs_check` (libdev 0.7.0, no `.libdev.exs` needed); user checks on, the
  same as the implementer's; `test/**` protected, test writer checks compile and load with
  warnings as errors, format, credo. It found the docs_check failure (`Mutex.LockError`
  without `@moduledoc`) and the 122 s cold dialyzer. It did not ask where the config and the
  lists go: `.claude/stir.json` committed, lists in `context/stir`.
- **8.6 min in all** (23:57:16 to 00:05:54 UTC; run 6: 7 min). One stop for the user, at
  the start: the leftover `:meta` option, ignored (the same question and answer as run 6).
  Then no stop until the end. One commit (`22791be`), 35 tests green, every check green,
  no excuse added (the 5 baseline ones moved).

| Step | Span | Minutes |
| --- | --- | --- |
| Spec question, reads, draft list | 23:57–23:58 | 0.8 |
| List review: a pair (0.6, 0.8), one more round (0.7) | 23:58–23:59 | 1.7 |
| Test writer | 23:59–00:00 | 0.8 |
| Test review (pair): no finding | 00:01–00:01 | 0.6 |
| Implementer, then the orchestrator's `await/2` test | 00:01–00:03 | 1.9 |
| Code review round 1 (pair), fixes | 00:03–00:05 | 1.2 |
| Round 2: nothing, finish | 00:05–00:05 | 0.4 |

- Output tokens: list reviewers 8,600, 12,300 and 14,100; test writer 8,300; test code
  reviewers 7,400 each; implementer 9,800 with its resume; impl code reviewers 3,800 to
  5,300; orchestrator 35,000.
- The list: Added 4 (the ignored `meta:`, a multi lock without `meta`, both `get_meta/1`
  gone), Updated 5 entries (8 tests), Deleted none: run 6's list nearly line for line. Both
  first reviewers found the new single-key lock leaf repeating "can acquire lock": merged.
- As in run 6, the old metadata test was the only caller of `await/2`. The implementer
  excused the line; the orchestrator wrote the test itself (a small fix, as the skill
  allows) and the excuse went. Both impl code reviewers found the same two cleanups: two
  `await_sorted` clauses that differed only by the metadata, and a README paragraph left
  under the wrong heading.
- Code: `lib` +15/−47 (run 6: +15/−47, original: +16/−46), README +4/−22, tests +47/−33.
- Findings:
  - **The branch came out as `stir/stir/mutex-remove-meta`**: the orchestrator passed
    `--branch stir/mutex-remove-meta`, and `stirctl baseline` prefixes `stir/`. The skill
    names the branch `stir/<name>` and the option `--branch <name>`. It renamed the branch
    at the end.
  - The decision went into `~/specs/mutex-remove-meta.md` under "Decided with the user", as
    the skill says. The test bed's spec must be restored after each run (done).
  - The guard denied an implementer command (`git stash` to compare coverage); it went on.
  - The plugin comes from a `directory` marketplace: the sessions load the skills, agents
    and `stirctl` from this checkout (`/home/lud/src/stir`), not from the plugin cache.
    Editing the checkout during a run changes the running session.

## Run 7 (2026-12-07, jsv error levels, `~/src/_tmp/jsv-levels`, a larger refactor)

Plugin at `12d9548`, as runs 5 and 6. Orchestrator session
`e791fd67-bbd2-4e80-9dee-6df6cd3914d1`. One stop for the user, about 15 s.

- **36 min in all** (16:50:27 to 17:26:41 UTC). One batch, one commit (`3f09aeb`), 8,437
  tests green, every check green, one excuse added (a deprecated function no test calls).
- **Contaminated at the list stage.** In its first minute the orchestrator listed
  `~/src/jsv*`, read the finished builder code in the user's real checkout, and ran `git
  show bdb7080 -- test`, the diff of the PR's test changes; it said so when it presented
  the list, took the form of `:error_formatter` from it, and asked whether to move the
  checkout. Told to keep every agent inside the copy from then on, it did. So the list
  cannot be compared with the PR's tests; the rest of the run stands. Runs 4 to 6 never
  read `~/src/mutex`.
- Timeline:

| Step | Span | Minutes |
| --- | --- | --- |
| Test list: draft (with the peek), a pair, two more rounds (3, the cap) | 16:50–17:02 | 12.3 |
| Test writer | 17:03–17:09 | 6.5 |
| Test review (pair): no finding | 17:10–17:12 | 2.6 |
| Implementer | 17:12–17:18 | 5.4 |
| Code review round 1 (pair), fixes | 17:19–17:23 | 4.6 |
| Round 2: one design finding rejected, finish | 17:24–17:26 | 2.3 |

- The list: 12 Added, 18 Updated, 1 Deleted. The list reviewers were the slowest agents:
  2.2 to 3.4 min and 32,000 to 44,000 tokens each, three rounds.
- Test writer: 6.5 min, 66,000 tokens. Implementer: 5.4 min, then fixes (45,000 tokens in
  all).
- Code: `lib` +188/−161 (original: +193/−176). Tests: +408/−60, of which a new
  294-line `custom_vocabularies_test.exs` for `:error_formatter` (original: +65/−64).
- Code review round 1 (no bug against the spec): a non-integer level crashes instead of
  becoming 10, a crash replaced by calling the formatter without a key, one helper for
  five copies of the child-building code, a special case and a formatter that could
  never apply removed, the docs pointing at the deprecated arities. Rejected: the old
  tuple format of a formatter ignoring the level arg (found by both reviewers, judged
  unusual), moving the helper into public API.

## Run 6 (2026-12-07, mutex remove metadata, `~/src/_tmp/mutex-meta`, a refactor)

Plugin at `12d9548`, as run 5. Orchestrator session `fc332109-e6fb-440c-af77-ff44a40e2f4a`.
Two questions to the user, about 40 s in all.

- **7 min in all** (15:48:06 to 15:55:08 UTC). One batch, one commit (`2c20bfd`), 35 tests
  green, every check green, no excuse added (the 5 baseline ones moved with the code).
- Every agent under a minute but the implementer (2.4 min): list reviewers 0.6 and 0.9
  min, test writer 0.5 min, test code reviewers about 0.5 min, impl code reviewers 0.3 to
  0.4 min. Output tokens 3,500 to 13,600 each.
- The question that the spec left open came first: a leftover `:meta` option. Ignored,
  like any unknown option, no test (the original did the same).
- **The list**: Updated 7 entries (the 5 setups passing `meta:`, "can acquire lock",
  "mutex can hold metadata" renamed and kept for its checks on `under` and `under_all`),
  Added 3 (the `Lock` struct has no `meta`, the two `get_meta/1` no longer exported),
  Deleted none. Both reviewers: no finding.
  - The original deleted "mutex can hold metadata" (about 60 lines); the orchestrator kept
    it because it also checks `under` and `under_all`: defensible.
  - The 3 Added tests check an absence: nothing breaks if the functions stay, and the
    compiler and dialyzer catch any caller. The user's decision: no rule against them;
    enforcing a removal is sometimes important, and a spec may ask for it.
- Code review round 1 (pair): the old metadata test was the only caller of `await/2`, so
  its clause lost coverage and the implementer had excused it; a test for `await/2`
  instead, the excuse removed. A test that `await_all` returns exactly its keys. A clause
  of `await_sorted/4` that existed only to read the metadata, removed. Round 2: nothing.
- Code: `lib` +15/−47 (original: +16/−46), README −22. Tests +41/−31 (original: +6/−66).

## Run 5 (2026-12-07, mutex FIFO, `~/src/_tmp/mutex-run5`, branch `stir/mutex-fifo`)

Plugin at `12d9548`: the Added, Updated and Deleted sections, the test writer at medium,
stubs never remove code, orders forced not slept. Same spec, same config as run 4, a fresh
copy. Orchestrator session `485a5960-830c-4bc6-953b-9c6258d59652`. The user's answers took
about 20 s (one stop, two questions).

- **32 min in all** (13:55:13 to 14:27:32 UTC), against 43 for run 4. One batch, one
  commit (`a90dba8`), 79 tests green, every check green, no excuse added.

| Step | Run 4 | Run 5 |
| --- | --- | --- |
| Test list | 7.8 min, 3 rounds | 6.2 min, 2 rounds |
| Test writer, first pass | about 12 min, 130,000 tokens | 5.2 min, 60,000 tokens |
| Test review and fixes | 5.6 min, 1 round | 8.3 min, 2 rounds |
| Implementer | 1.4 min | 1.6 min |
| Code review rounds and fixes | 15.4 min, 4 rounds | 9.6 min, 3 rounds |

- **The sections on their first real use**: Added 15 leaves (19 tests after the reviews);
  Updated 2 entries, the two helpers that read the server's state; Deleted 4 tests of
  `waiter_guarantees_test.exs` (3 in the list, 1 added after the test review), each with
  the Added leaf that covers it. The deletion run 4 made on its own is now in the list.
- The `give_away` to a waiting heir came up at the list stage this time (run 4: in code
  review round 3), answered the same way.
- Code: `lib` +88/−72 (run 4: +119/−84, original: +79/−65). Tests: +666/−142, a 617-line
  test file (run 4: +613/−172).
- Code review found: an `await` timing out on a key its caller owns released it (as in run
  4), the same through `give_away` to a waiter timing out, and `await(mutex, key, 0)` on a
  free key leaving the caller owning a key it does not know about (a leak the old code had,
  rejected as out of scope in run 4, a leaf here). Rejected: three old tests in
  `mutex_test.exs` overlapping the new ones, as cleanup outside the change.
- Output tokens: test writer 100,500 with its resumes, implementer 28,000, list reviewers
  21,000 to 26,000, test code reviewers 34,000 to 37,000, impl code reviewers 12,000 to
  21,000.

## Replay 4: the test writer at medium effort (2026-12-07)

Run 4's exact brief to the test writer (batch `fifo-grant`, 23 leaves), twice, each in a
worktree of the mutex copy at `4aa75d3`, with a copy of `agents/test-writer.md` at
`effort: medium`. Compared with run 4's first pass (high, the session's effort), whose
tests are still in the copy's history (`a69286a`).

| Test writer | Time | Output tokens | Tool calls | Tests | Fail on the old code |
| --- | --- | --- | --- | --- | --- |
| high (run 4, first pass) | about 12 min | 130,000 | 35 | 23 | 11 |
| medium, replay 1 | 5.0 min | 57,000 | 15 | 23 | 12 |
| medium, replay 2 | 10.5 min | 99,000 | 26 | 23 | 18 |

- All three: one test per leaf; both medium suites pass entirely on run 4's
  implementation. The medium ones changed `test/support/utils.ex` (the helper no longer
  reads the server's state) and `test/mutex_test.exs`, and deleted no existing test; run
  4's first pass deleted `waiter_guarantees_test.exs` (142 lines).
- Two fresh test code reviewers (high) on each medium suite, run 4's brief, 3.3 to 4.4 min
  and 33,000 to 48,000 tokens each:
  - Replay 1: one reviewer found nothing against the batch; the other found six tests on
    the other ways a key is freed that pass on today's wake-all code. **Run 4's two
    reviewers found the same flaw in its high-effort first pass.**
  - Replay 2: no such flaw (the tests suspend the waiters, 18 fail on the old code). Both
    reviewers: the forced timeout race can miss its window on a loaded run (a margin to
    widen); one: a barrier missing before "B and C stay blocked".
  - Three of the four point at five tests of `waiter_guarantees_test.exs` that now repeat
    leaves of the batch (`extra`, `existing`): what run 4's test writer deleted on its own.
- Medium is as good as high on this batch, at 45 to 75 % of the tokens and 40 to 90 % of
  the time. The spread between the two medium runs is wide (5 and 10.5 min).

## Decisions

- **`--branch` takes the whole branch name** (2026-12-15), from run 8, where `stirctl`
  prefixed `stir/` to a name that had it already. Nothing in `stirctl` depends on the
  prefix: it is a preference. The branch follows the naming rules of the user or the
  project; `stir/<name>` is the default when there are none.
- **Elixir: warnings as errors by default**, recommended by `/stir:setup` whatever the
  project does in its CI (the user's decision): `mix compile --warnings-as-errors` among
  the implementer checks, and for the test writer (2026-12-07, from the setup of another
  project): `MIX_ENV=test mix compile
  --warnings-as-errors` covers `lib` and the test support code, `mix test --exclude test
  --warnings-as-errors` the test files only; together they catch every warning the
  implementer could not fix. The test writer writes stubs that compile without warnings
  (`_` on unused arguments, a warning a stub causes in a caller kept off in the stub).
  Not in the implementer checks with `mix libdev.check` (2026-12-19, from the setup of
  another project): libdev compiles first and its warnings checks fail on the warnings,
  the separate check only repeats them.
  `--include __none__` on the test files check, and that check among the implementer
  checks of a project without `mix libdev.check` (2026-12-20): an `include` filter set by
  `test_helper.exs` or the config wins over `--exclude test` and runs the tests it names;
  an `--include` on the command line replaces it. The implementer's code can cause a
  warning in a test file (a `@deprecated` function, a match the type checker sees can
  never succeed), which the tests' run only prints.
- **`effort: high` on the test list reviewer and the test code reviewer** (2026-12-06).
  Tried `medium` first (`988056a`): replay 1 shows it misses gaps high finds every time,
  for a few minutes saved per run. Set explicitly, so the reviewers no longer depend on the
  effort of the session that starts them.
- **Added, Updated and Deleted sections in the list** (2026-12-07), from run 4, where the
  test writer deleted 4 existing tests on the orchestrator's word, with no entry in the
  list. Each section optional, written only when it has entries (`### Added`, the trees;
  `### Updated`, an existing test by file and name and what it checks now; `### Deleted`,
  an existing test and why it goes). Before batches they sit under the list's title, then
  under each batch. The list writer reads the existing tests the change touches; the list
  reviewer checks the entries; the test writer changes or removes no other existing test;
  the test code reviewer checks both. The stubs and no-sleep rules went in the test writer
  (`7fd4b5e`).
- **`effort: medium` on the test writer** (2026-12-07), from replay 4: tests as good as
  at high, for about half the tokens. The reviewers stay at high: replay 1 showed they
  lose findings at medium, and they judge the test writer's work.
- **No Bash for the test list reviewer** (2026-12-06, `988056a`). In run 2 its Bash calls
  were all `cat`, `ls` and `grep` on the code: Read, Glob and Grep do the same, and without
  Bash it cannot run or build anything. Replay 1: no finding lost. The test code reviewer keeps Bash for now: it reads the
  tests through `git diff <range>` and runs the red tests once. Taking Bash away from it
  needs both given to it as it starts (the diff in a file, the red run's output, as the
  checks' results already are).

- **Proportionate tests, strict code, two reviewers in parallel** (2026-12-06,
  `727f3a2`), from the proportion problem of run 2 and replay 1:
  - The test list keeps the rules of the spec and the edges likely in real use or costly
    when wrong; a combination is a line only when its outcome differs from what its
    conditions give alone. The list reviewer, the test writer and the code reviewers hold
    the same bar.
  - Strict code (see "What stir relies on") in the implementer's prompt; the impl code
    reviewer reports lenient code; the test writer tests only the cases the batch names,
    with the whole outcome where the line is precise.
  - The implementer gets the intent of the feature, written once by the orchestrator and
    confirmed with the batches. Not the spec, not the list.
  - Every review (list, test code, impl code) starts with two reviewers at once: they find
    different things (replay 1), and two cost no extra time. Then one reviewer per round
    while a round brings accepted findings; `minReviewRounds` defaults to 1, the maximum
    stays a cap.
  - Every finding states a scenario: what someone does, and what goes wrong. The
    orchestrator judges it as written, against the bar, without imagining another use.
    Reviewers report no nits.
  - As few batches as possible: one unless the list has parts that stand on their own.
  - A spec given as a pull request, an issue or a conversation is written to
    `<name>.spec.md` next to the list, so the agents can read it.

## Next

- **Sonnet for the test writer**, never tried: the effort was measured (replay 4), not the
  model. A replay like replay 4: run 4's brief to the test writer on the mutex FIFO batch
  (23 leaves), twice with `model: sonnet` at medium effort, each suite run on the code
  before the feature and on run 4's implementation, and read by two test code reviewers
  at high. Compare with replay 4's two medium Opus suites (5.0 and 10.5 min, 57,000 and
  99,000 tokens, 12 and 18 tests failing on the old code) and with run 4's high-effort
  first pass. The mutex copy and replay 4's worktrees are deleted: rebuild the copy from
  `~/src/mutex` at `1c09d42` with run 5's setup (libdev, excoveralls, `excuse` with the
  uncovered blocks excused, `.libdev.exs`, `.claude/stir.json`). Run 4's implementation,
  the green reference of replay 4, went with the copy: use the original `fdfcd0b`, on
  which the suites should pass but for the leaves of its three known gaps (`give_away` to
  a waiting heir, a timed-out `await` on an owned key, a dead waiter briefly granted).
- **Repeat run 7** (jsv error levels) from a fresh copy, with `~/src/jsv` out of reach for
  the run: run 7's list was written after reading the original commit's tests. The open
  question it answers: are the tests in proportion on a large refactor (run 7 wrote six
  times the PR's test lines, with a 294-line file for `:error_formatter`).
- **A list reviewer without the code**: the spec and the list in its prompt, no tools. The
  list writer reads the code; the reviewer checks the list against the spec only. Run 3's
  scope creep came from the reviewers' reads. Replay on run 3's first draft (148 lines),
  against its two round-1 reviews.
- **The test writer's cost is not the number of tests** (replay 3): 59 tests cost 211,000
  tokens, 442 cost 283,000. What it spends on: the harness and settling what each leaf
  means. Its effort is now medium (replay 4); testing guidance in `CLAUDE.md` is the next
  lever.
- **The test code reviewers are slow**: 3.2 to 4.4 min and 33,000 to 51,000 tokens each,
  two at once, on a 23-test batch (run 4, replay 4).
- **Testing guidance per project**: the test writer gets rules on what to test, nothing on
  how tests are written in the project (how to test processes, force an order, fake the
  network). Run 4's tests force orderings with sleeps and pauses in 10 places. The
  guidance belongs in the project's `CLAUDE.md` (the user's decision): subagents load it
  already, so it reaches the test writer and the reviewers with no stir config. The rules
  themselves (synchronize, never sleep to force an order) belong there, not in stir.
  Should also cut what the test writer works out again on each run.
- **The implementer's brief**: facts yes, design orders no (low priority: accepted for
  now).
- **Keep the original out of reach** (run 7): the orchestrator searched `~/src/jsv*` and
  read the original commit's tests. A run needs the original repository moved away for
  its duration, or a sandbox where only the copy is visible. Not a rule for stir: in real
  use, reading other repositories is often right.
- **A spec as the user usually writes it** (a short text or a conversation) for a later
  run: it measures the flow on its usual input, and the step that writes the spec to a
  file.
- Target, still: the whole run in about 30 minutes, tests at most about twice the code.
- **Proportion, background** (run 2): most of the time went to the tests, not the code.
  The list crossed every set (each error × each command × each local state), and the
  reviewers' bar ("a plausible implementation would get it wrong") kept adding edge cases
  that will not happen in use; replay 1's "high only" findings are of that kind. After run
  3, re-judge the reviewers' effort against the new bar.
- Maybe a coverage pass by the list writer, in its own turn: re-read the spec once against
  the draft and add the requirements it missed.
- Later, if still too slow: overlap the batches (the test writer writes batch N+1 while
  batch N is implemented), which needs a worktree for the test writer.
