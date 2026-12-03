import { existsSync } from "node:fs";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { git, gitOk, GitError, repoRoot } from "./git.ts";
import { gate, guard, launch, log, stopReminder } from "./hooks.ts";
import type { Io } from "./io.ts";
import { print } from "./io.ts";
import type { Check } from "./state.ts";
import { clearItem, configFile, readConfig, readItem, StirError, writeItem } from "./state.ts";
import { checkProblems, listTests, verifyAll } from "./verify.ts";

const USAGE = `Usage: stirctl <command>

  start <item>                 Run the start checks, commit the tests on the work branch stir/<item>,
                               record the baseline
  verify [--baseline <sha>]    Check protected paths, test list and the implementer checks
  commit-round <message>       Commit the current changes
  finish <message>             Squash the item into one commit and clear its state
  status                       Show the item in progress
  config [<key>]               Show the configuration, or one value of it (for the skills)

Hooks (read the hook input on stdin):
  gate                         PreToolUse on SubagentHandback
  launch                       PreToolUse on Agent: the implementer starts on the recorded baseline
  stop-reminder                SubagentStop of the implementer
  guard                        PreToolUse on Bash: read-only git for the subagents
  log --tag <tag>              Append the hook input to the log`;

type Args = { positionals: string[]; values: { baseline?: string; tag?: string } };

function requireRoot(io: Io): string {
  const root = repoRoot(io.cwd);
  if (root === null) throw new StirError("not in a git repository");
  return root;
}

const LOCAL_CONFIG = ":(exclude).claude/stir.local.json";

function staged(root: string, pathspecs: string[] = ["."]): boolean {
  git(["add", "-A", "--", ...pathspecs, LOCAL_CONFIG], root);
  return !gitOk(["diff", "--cached", "--quiet"], root);
}

function start(io: Io, { positionals }: Args): number {
  const item = positionals[0];
  if (!item || !/^[a-z0-9][a-z0-9-]*$/.test(item)) {
    throw new StirError("start needs an item name in kebab-case: stirctl start <item>");
  }
  const root = requireRoot(io);
  const config = readConfig(root);
  const existing = readItem(root);
  if (existing !== null && existing.item !== item) {
    throw new StirError(`item "${existing.item}" is in progress: finish it first`);
  }
  if (!gitOk(["rev-parse", "--verify", "HEAD"], root)) {
    throw new StirError("the repository has no commit yet");
  }
  const branch = existing?.branch ?? `stir/${item}`;
  const switching = git(["branch", "--show-current"], root).trim() !== branch;
  if (switching) {
    if (existing !== null) throw new StirError(`switch back to ${branch} first`);
    if (gitOk(["rev-parse", "--verify", `refs/heads/${branch}`], root)) {
      throw new StirError(`branch ${branch} already exists`);
    }
  }
  if (existing === null && git(["status", "--porcelain", "--", ".", LOCAL_CONFIG], root).trim() === "") {
    throw new StirError("nothing to commit: write the tests first");
  }
  const problems = checkProblems(config.startChecks, root);
  if (problems.length > 0) {
    print(io, `FAILED\n\n${problems.join("\n\n")}\n\nNothing was committed: fix it, then run \`stirctl start ${item}\` again.`);
    return 1;
  }
  if (switching) git(["switch", "-c", branch], root);
  const base = existing?.base ?? git(["rev-parse", "HEAD"], root).trim();
  const scope = existing === null ? ["."] : config.protected.map((glob) => `:(glob)${glob}`);
  if (staged(root, scope)) {
    git(["commit", "-q", "-m", existing ? `test(${item}): update the tests` : `test(${item}): add the tests`], root);
  }
  const baseline = git(["rev-parse", "HEAD"], root).trim();
  const tests = listTests(config, root);
  writeItem(root, { item, branch, base, baseline, tests });
  print(io, `item: ${item}\nbranch: ${branch}\nbase: ${base}\nbaseline: ${baseline}\ntests listed: ${config.listTests ? tests.length : "not available"}`);
  print(io, `\nKeep the baseline: check every FINISHED with \`stirctl verify --baseline ${baseline}\`.`);
  print(io, `Reviewers review the whole item, tests included: \`${base.slice(0, 12)}..HEAD\`.`);
  return 0;
}

function verify(io: Io, { values }: Args): number {
  const root = requireRoot(io);
  const config = readConfig(root);
  const item = readItem(root);
  const given = values.baseline;
  const baseline = given ?? item?.baseline;
  if (!baseline) throw new StirError("no baseline: give --baseline <sha>");
  const problems: string[] = [];
  if (given && item && !item.baseline.startsWith(given) && !given.startsWith(item.baseline)) {
    problems.push(`The recorded baseline ${item.baseline} differs from ${given}: the state file was changed.`);
  }
  problems.push(...verifyAll(config, baseline, item?.tests ?? [], root));
  if (problems.length === 0) {
    print(io, "OK");
    return 0;
  }
  print(io, `FAILED\n\n${problems.join("\n\n")}`);
  return 1;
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
  const item = readItem(root);
  if (item === null) throw new StirError("no item in progress");
  if (git(["status", "--porcelain"], root).trim() !== "") {
    throw new StirError("the working tree has changes: commit the round first");
  }
  git(["reset", "--soft", item.base], root);
  git(["commit", "-q", "-m", message], root);
  clearItem(root);
  print(io, `${git(["rev-parse", "HEAD"], root).trim()} on ${item.branch}`);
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
      `- Start checks, run by \`stirctl start\` before it commits the tests, in order:\n${list(values.startChecks)}`,
      `- Implementer checks, a FINISHED must pass them, in order:\n${list(values.implementerChecks)}`,
      `- Review rounds: at least ${values.minReviewRounds}, at most ${values.maxReviewRounds}`,
    ].join("\n"),
  );
}

function status(io: Io): void {
  const item = readItem(requireRoot(io));
  print(io, item === null ? "no item in progress" : JSON.stringify(item, null, 2));
}

type Command = { options?: "baseline" | "tag"; run: (io: Io, args: Args) => number | void | Promise<void> };

const COMMANDS: Record<string, Command> = {
  start: { run: start },
  verify: { options: "baseline", run: verify },
  "commit-round": { run: commitRound },
  finish: { run: finish },
  status: { run: status },
  config: { run: config },
  gate: { run: gate },
  launch: { run: launch },
  "stop-reminder": { run: stopReminder },
  guard: { run: guard },
  log: { options: "tag", run: (io, { values }) => log(io, values.tag ?? "untagged") },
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
    const options = command.options ? { [command.options]: { type: "string" as const } } : {};
    args = parseArgs({ args: rest, options, allowPositionals: true, strict: true });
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
