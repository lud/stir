import { existsSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { ParseArgsOptionsConfig } from "node:util";
import { excluding, git, gitOk, GitError, repoRoot } from "./git.ts";
import { gate, guard, launch, log, reviewContext, stopReminder, userCheckHook } from "./hooks.ts";
import type { Io } from "./io.ts";
import { print } from "./io.ts";
import type { Check } from "./state.ts";
import { clearBatch, configFile, LOCAL_CONFIG_PATH, readBatch, readConfig, saveChecks, StirError, writeBatch } from "./state.ts";
import { carryImplementerChecks, userCheck } from "./user-check.ts";
import { listTests, pathspecs, runChecks, verifyAll } from "./verify.ts";

const USAGE = `Usage: stirctl <command>

  baseline <batch> [--branch <name>] [--protect <path>]...
                               Run the test writer checks, commit the tests of the batch, record
                               the baseline. On a new branch <name>, refused when it exists, or on
                               the current branch. --protect adds a path to the protected paths
                               of the batch, unless it is outside the repository or git ignores it.
  verify [--baseline <sha>]    Check protected paths, test list and the implementer checks
  commit-round <message>       Commit the current changes
  finish <message>             Squash the batch into one commit and clear its state
  user-check [--once-per-tree] Run the user checks when no batch is in progress. Exits with 2
                               when one fails, 1 on an error. Skips files unchanged since the
                               checks passed; with --once-per-tree, since they failed too.
  status                       Show the batch in progress
  config [<key>]               Show the configuration, or one value of it (for the skills)

Hooks (read the hook input on stdin):
  gate                         PreToolUse on SubagentHandback
  launch                       PreToolUse on Agent: the implementer starts on the recorded baseline
  stop-reminder                SubagentStop of the implementer and the test writer
  review-context               SubagentStart of the code reviewers: the results of the checks
  user-check-hook              Stop: the user checks, once per state of the files
  guard                        PreToolUse on Bash: read-only git for the subagents
  log --tag <tag>              Append the hook input to the log`;

type Args = {
  positionals: string[];
  values: { baseline?: string; tag?: string; branch?: string; protect?: string[]; "once-per-tree"?: boolean };
};

const KEBAB = /^[a-z0-9][a-z0-9-]*$/;

function requireRoot(io: Io): string {
  const root = repoRoot(io.cwd);
  if (root === null) throw new StirError("not in a git repository");
  return root;
}

function staged(root: string, pathspecs: string[] = ["."]): boolean {
  git(["add", "-A", "--", ...pathspecs, ...excluding(LOCAL_CONFIG_PATH, root)], root);
  return !gitOk(["diff", "--cached", "--quiet"], root);
}

function protectPaths(io: Io, root: string, given: string[]): { inside: string[]; outside: string[]; ignored: string[] } {
  const inside: string[] = [];
  const outside: string[] = [];
  const ignored: string[] = [];
  for (const path of given) {
    const fromRoot = relative(root, resolve(io.cwd, path));
    if (fromRoot === "" || fromRoot.startsWith("..") || isAbsolute(fromRoot)) outside.push(path);
    else if (gitOk(["check-ignore", "-q", "--", fromRoot], root)) ignored.push(path);
    else inside.push(fromRoot);
  }
  return { inside, outside, ignored };
}

function targetBranch(current: string, name: string | undefined, root: string): string {
  if (name === undefined) {
    if (current === "") throw new StirError("HEAD is detached: switch to a branch, or give --branch <name>");
    return current;
  }
  if (!gitOk(["check-ref-format", "--branch", name], root)) {
    throw new StirError(`--branch: ${name} is not a valid branch name for git`);
  }
  return name;
}

function commitBaseline(io: Io, { positionals, values }: Args): number {
  const batch = positionals[0];
  if (!batch || !KEBAB.test(batch)) {
    throw new StirError("baseline needs a batch name in kebab-case: stirctl baseline <batch>");
  }
  const root = requireRoot(io);
  const config = readConfig(root);
  const existing = readBatch(root);
  if (existing !== null && existing.batch !== batch) {
    throw new StirError(`batch "${existing.batch}" is in progress: finish it first`);
  }
  if (!gitOk(["rev-parse", "--verify", "HEAD"], root)) {
    throw new StirError("the repository has no commit yet");
  }
  const current = git(["branch", "--show-current"], root).trim();
  const branch = targetBranch(current, values.branch, root);
  if (existing !== null && (branch !== existing.branch || current !== existing.branch)) {
    throw new StirError(`batch "${batch}" is in progress on ${existing.branch}: switch back to it first`);
  }
  if (branch !== current && gitOk(["rev-parse", "--verify", `refs/heads/${branch}`], root)) {
    throw new StirError(`--branch: ${branch} exists already: name a new branch, or switch to it to work on it`);
  }
  if (existing === null && git(["status", "--porcelain", "--", ".", ...excluding(LOCAL_CONFIG_PATH, root)], root).trim() === "") {
    throw new StirError("nothing to commit: write the tests first");
  }
  const { problems, outputs } = runChecks(config.testWriterChecks, root);
  if (problems.length > 0) {
    print(io, `FAILED\n\n${problems.join("\n\n")}\n\nNothing was committed: fix it, then run \`stirctl baseline ${batch}\` again.`);
    return 1;
  }
  if (branch !== current) git(["switch", "-q", "-c", branch], root);
  const { inside, outside, ignored } = protectPaths(io, root, values.protect ?? []);
  const protect = [...new Set([...(existing?.protect ?? []), ...inside])];
  const base = existing?.base ?? git(["rev-parse", "HEAD"], root).trim();
  const scope = existing === null ? ["."] : pathspecs(config, protect);
  if (staged(root, scope)) {
    git(["commit", "-q", "-m", existing ? `test(${batch}): update the tests` : `test(${batch}): add the tests`], root);
  }
  const baseline = git(["rev-parse", "HEAD"], root).trim();
  const tests = listTests(config, root);
  writeBatch(root, { batch, branch, base, baseline, tests, protect });
  saveChecks(root, "test-writer", outputs);
  print(
    io,
    [
      `batch: ${batch}`,
      `branch: ${branch}`,
      `base: ${base}`,
      `baseline: ${baseline}`,
      `protected besides the tests: ${protect.length > 0 ? protect.join(", ") : "(none)"}`,
      ...(outside.length > 0 ? [`ignored, outside the repository: ${outside.join(", ")}`] : []),
      ...(ignored.length > 0 ? [`ignored, git ignores them: ${ignored.join(", ")}`] : []),
      `tests listed: ${config.listTests ? tests.length : "not available"}`,
    ].join("\n"),
  );
  print(io, `\nKeep the baseline: check every FINISHED with \`stirctl verify --baseline ${baseline}\`.`);
  print(io, `The test code reviewer reviews the tests of the batch: \`${base.slice(0, 12)}..${baseline.slice(0, 12)}\`.`);
  print(io, `The impl code reviewer reviews the whole batch, tests included: \`${base.slice(0, 12)}..HEAD\`.`);
  return 0;
}

function verify(io: Io, { values }: Args): number {
  const root = requireRoot(io);
  const config = readConfig(root);
  const state = readBatch(root);
  const given = values.baseline;
  const baseline = given ?? state?.baseline;
  if (!baseline) throw new StirError("no baseline: give --baseline <sha>");
  const problems: string[] = [];
  if (given && state && !state.baseline.startsWith(given) && !given.startsWith(state.baseline)) {
    problems.push(`The recorded baseline ${state.baseline} differs from ${given}: the state file was changed.`);
  }
  const checks = verifyAll(config, { baseline, tests: state?.tests ?? [], protect: state?.protect ?? [] }, root);
  problems.push(...checks.problems);
  if (problems.length === 0) {
    saveChecks(root, "implementer", checks.outputs);
    print(io, "OK");
    return 0;
  }
  print(io, `FAILED\n\n${problems.join("\n\n")}`);
  return 1;
}

function runUserCheck(io: Io, { values }: Args): number {
  let result;
  try {
    result = userCheck(io.cwd, values["once-per-tree"] ?? false);
  } catch (error) {
    io.stderr.write(`stirctl: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  switch (result.outcome) {
    case "not set up":
      print(io, "stir is not set up in this project: nothing to check");
      return 0;
    case "batch in progress":
      print(io, `batch "${result.batch}" is in progress: the user checks do not run`);
      return 0;
    case "no checks":
      print(io, "no user checks: `userChecks` is empty");
      return 0;
    case "unchanged":
      print(io, result.passed ? "OK: no change since the user checks passed" : "no change since the user checks failed: not reported again");
      return 0;
    case "passed":
      print(io, "OK");
      return 0;
    case "failed":
      io.stderr.write(`FAILED\n\n${result.problems.join("\n\n")}\n`);
      return 2;
  }
}

function commitRound(io: Io, { positionals }: Args): void {
  const message = positionals.join(" ").trim();
  if (message === "") throw new StirError("commit-round needs a message");
  const root = requireRoot(io);
  if (!staged(root)) {
    print(io, "nothing to commit");
    return;
  }
  git(["commit", "-q", "-m", message], root);
  print(io, git(["rev-parse", "HEAD"], root).trim());
}

function finish(io: Io, { positionals }: Args): void {
  const message = positionals.join(" ").trim();
  if (message === "") throw new StirError("finish needs the message of the commit");
  const root = requireRoot(io);
  const state = readBatch(root);
  if (state === null) throw new StirError("no batch in progress");
  if (git(["status", "--porcelain"], root).trim() !== "") {
    throw new StirError("the working tree has changes: commit the round first");
  }
  carryImplementerChecks(root);
  git(["reset", "--soft", state.base], root);
  git(["commit", "-q", "-m", message], root);
  clearBatch(root);
  print(io, `${git(["rev-parse", "HEAD"], root).trim()} on ${state.branch}`);
}

function config(io: Io, { positionals }: Args): void {
  const key = positionals[0];
  const root = requireRoot(io);
  if (!existsSync(configFile(root))) {
    print(io, key ? "(not configured)" : "stir is not set up in this project: there is no `.claude/stir.json`. Tell the user to run `/stir:setup`, and stop.");
    return;
  }
  const values = readConfig(root);
  if (key) {
    const value = (values as Record<string, unknown>)[key];
    if (value === undefined) throw new StirError(`unknown configuration key: ${key}`);
    print(io, typeof value === "string" || typeof value === "number" ? String(value) : JSON.stringify(value));
    return;
  }
  const file = relative(root, configFile(root));
  const list = (checks: Check[]) => checks.map((check) => `  - ${check.name}: \`${check.run}\``).join("\n") || "  (none)";
  print(
    io,
    [
      `- Read from: \`${file}\``,
      `- Protected paths (the tests): ${values.protected.map((glob) => `\`${glob}\``).join(", ")}`,
      `- Command listing the tests: ${values.listTests ? `\`${values.listTests}\`` : "(none)"}`,
      `- Test writer checks, a FINISHED of the test writer and \`stirctl baseline\` must pass them, in order:\n${list(values.testWriterChecks)}`,
      `- Implementer checks, a FINISHED of the implementer must pass them, in order:\n${list(values.implementerChecks)}`,
      `- User checks, run when Claude ends a turn and no batch is in progress, in order:\n${list(values.userChecks)}`,
      `- Review rounds: at least ${values.minReviewRounds}, at most ${values.maxReviewRounds}`,
      `- Test list review rounds: at most ${values.maxListReviewRounds}`,
      `- Directory of the test lists and the specs stir writes: \`${values.testListDir}\``,
    ].join("\n"),
  );
}

function status(io: Io): void {
  const state = readBatch(requireRoot(io));
  print(io, state === null ? "no batch in progress" : JSON.stringify(state, null, 2));
}

type Command = { options?: ParseArgsOptionsConfig; run: (io: Io, args: Args) => number | void | Promise<void> };

const COMMANDS: Record<string, Command> = {
  baseline: { options: { branch: { type: "string" }, protect: { type: "string", multiple: true } }, run: commitBaseline },
  verify: { options: { baseline: { type: "string" } }, run: verify },
  "commit-round": { run: commitRound },
  finish: { run: finish },
  "user-check": { options: { "once-per-tree": { type: "boolean" } }, run: runUserCheck },
  status: { run: status },
  config: { run: config },
  gate: { run: gate },
  launch: { run: launch },
  "stop-reminder": { run: stopReminder },
  "review-context": { run: reviewContext },
  guard: { run: guard },
  "user-check-hook": { run: userCheckHook },
  log: { options: { tag: { type: "string" } }, run: (io, { values }) => log(io, values.tag ?? "untagged") },
};

function usage(io: Io, error?: string): number {
  io.stderr.write(`${error ? `stirctl: ${error}\n\n` : ""}${USAGE}\n`);
  return 2;
}

export async function run(argv: string[], io: Io): Promise<number> {
  const [name, ...rest] = argv;
  const command = Object.hasOwn(COMMANDS, name ?? "") ? COMMANDS[name] : undefined;
  if (command === undefined) return usage(io);
  let args: Args;
  try {
    args = parseArgs({ args: rest, options: command.options ?? {}, allowPositionals: true, strict: true }) as Args;
  } catch (error) {
    return usage(io, (error as Error).message);
  }
  try {
    return (await command.run(io, args)) ?? 0;
  } catch (error) {
    if (error instanceof StirError || error instanceof GitError) {
      io.stderr.write(`stirctl: ${error.message}\n`);
      return 2;
    }
    throw error;
  }
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {
    cwd: process.cwd(),
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
  });
}
