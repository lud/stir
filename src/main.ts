import { git, gitOk, GitError, repoRoot } from "./git.ts";
import { gate, guard, log, stopReminder } from "./hooks.ts";
import { clearItem, configFile, readConfig, readItem, StirError, writeItem } from "./state.ts";
import { existsSync } from "node:fs";
import { relative } from "node:path";
import { listTests, verifyAll } from "./verify.ts";

const USAGE = `Usage: stirctl <command>

  start <item>                 Commit the tests on the work branch stir/<item>, record the baseline
  verify [--baseline <sha>]    Check protected paths, test list and the configured checks
  commit-round <message>       Commit the current changes
  finish <message>             Squash the item into one commit and clear its state
  status                       Show the item in progress
  config [<key>]               Show the configuration, or one value of it (for the skills)

Hooks (read the hook input on stdin):
  gate                         PreToolUse on SubagentHandback
  stop-reminder                SubagentStop of the implementer
  guard                        PreToolUse on Bash: read-only git for the subagents
  log --tag <tag>              Append the hook input to the log`;

function requireRoot(): string {
  const root = repoRoot(process.cwd());
  if (root === null) throw new StirError("not in a git repository");
  return root;
}

function staged(root: string, pathspecs: string[] = ["."]): boolean {
  git(["add", "-A", "--", ...pathspecs, ":(exclude).claude/stir.local.json"], root);
  return !gitOk(["diff", "--cached", "--quiet"], root);
}

function start(args: string[]): void {
  const item = args[0];
  if (!item || !/^[a-z0-9][a-z0-9-]*$/.test(item)) {
    throw new StirError("start needs an item name in kebab-case: stirctl start <item>");
  }
  const root = requireRoot();
  const config = readConfig(root);
  const existing = readItem(root);
  if (existing !== null && existing.item !== item) {
    throw new StirError(`item "${existing.item}" is in progress: finish it first`);
  }
  if (!gitOk(["rev-parse", "--verify", "HEAD"], root)) {
    throw new StirError("the repository has no commit yet");
  }
  const branch = existing?.branch ?? `stir/${item}`;
  const current = git(["branch", "--show-current"], root).trim();
  if (current !== branch) {
    if (existing !== null) throw new StirError(`switch back to ${branch} first`);
    if (gitOk(["rev-parse", "--verify", `refs/heads/${branch}`], root)) {
      throw new StirError(`branch ${branch} already exists`);
    }
    git(["switch", "-c", branch], root);
  }
  const base = existing?.base ?? git(["rev-parse", "HEAD"], root).trim();
  const scope = existing === null ? ["."] : config.protected.map((glob) => `:(glob)${glob}`);
  if (staged(root, scope)) {
    git(["commit", "-q", "-m", existing ? `test(${item}): update the tests` : `test(${item}): add the tests`], root);
  } else if (existing === null) {
    throw new StirError("nothing to commit: write the tests first");
  }
  const baseline = git(["rev-parse", "HEAD"], root).trim();
  const tests = listTests(config, root);
  writeItem(root, { item, branch, base, baseline, tests });
  console.log(`item: ${item}\nbranch: ${branch}\nbase: ${base}\nbaseline: ${baseline}\ntests listed: ${config.listTests ? tests.length : "n/a (no command listing the tests is configured)"}`);
  console.log(`\nKeep the baseline: check every FINISHED with \`stirctl verify --baseline ${baseline}\`.`);
  console.log(`Reviewers review the whole item, tests included: \`${base.slice(0, 12)}..HEAD\`.`);
}

function verify(args: string[]): number {
  const root = requireRoot();
  const config = readConfig(root);
  const item = readItem(root);
  const index = args.indexOf("--baseline");
  const given = index >= 0 ? args[index + 1] : undefined;
  const baseline = given ?? item?.baseline;
  if (!baseline) throw new StirError("no baseline: give --baseline <sha>");
  const problems: string[] = [];
  if (given && item && !item.baseline.startsWith(given) && !given.startsWith(item.baseline)) {
    problems.push(`The recorded baseline ${item.baseline} differs from ${given}: the state file was changed.`);
  }
  problems.push(...verifyAll(config, baseline, item?.tests ?? [], root));
  if (problems.length === 0) {
    console.log("OK");
    return 0;
  }
  console.log(`FAILED\n\n${problems.join("\n\n")}`);
  return 1;
}

function commitRound(args: string[]): void {
  const message = args.join(" ").trim();
  if (message === "") throw new StirError("commit-round needs a message");
  const root = requireRoot();
  if (!staged(root)) {
    console.log("nothing to commit");
    return;
  }
  git(["commit", "-q", "-m", message], root);
  console.log(git(["rev-parse", "HEAD"], root).trim());
}

function finish(args: string[]): void {
  const message = args.join(" ").trim();
  if (message === "") throw new StirError("finish needs the message of the commit");
  const root = requireRoot();
  const item = readItem(root);
  if (item === null) throw new StirError("no item in progress");
  if (git(["status", "--porcelain"], root).trim() !== "") {
    throw new StirError("the working tree has changes: commit the round first");
  }
  git(["reset", "--soft", item.base], root);
  git(["commit", "-q", "-m", message], root);
  clearItem(root);
  console.log(`${git(["rev-parse", "HEAD"], root).trim()} on ${item.branch}`);
}

function config(args: string[]): void {
  const root = requireRoot();
  if (!existsSync(configFile(root))) {
    console.log(args[0] ? "(not configured)" : "stir is not set up in this project: there is no `.claude/stir.json`. Tell the user to run `/stir:setup`, and stop.");
    return;
  }
  const values = readConfig(root);
  if (args[0]) {
    const value = (values as Record<string, unknown>)[args[0]];
    if (value === undefined) throw new StirError(`unknown configuration key: ${args[0]}`);
    console.log(typeof value === "string" || typeof value === "number" ? String(value) : JSON.stringify(value));
    return;
  }
  const file = relative(root, configFile(root));
  const checks = values.checks.map((check) => `  - ${check.name}: \`${check.run}\``).join("\n") || "  (none)";
  console.log(
    [
      `- Read from: \`${file}\``,
      `- Protected paths (the tests): ${values.protected.map((glob) => `\`${glob}\``).join(", ")}`,
      `- Command listing the tests: ${values.listTests ? `\`${values.listTests}\`` : "(none)"}`,
      `- Checks a FINISHED must pass, in order:\n${checks}`,
      `- Review rounds: at least ${values.minReviewRounds}, at most ${values.maxReviewRounds}`,
    ].join("\n"),
  );
}

function status(): void {
  const item = readItem(requireRoot());
  console.log(item === null ? "no item in progress" : JSON.stringify(item, null, 2));
}

async function main(argv: string[]): Promise<number> {
  const [command, ...args] = argv;
  switch (command) {
    case "start":
      start(args);
      return 0;
    case "verify":
      return verify(args);
    case "commit-round":
      commitRound(args);
      return 0;
    case "finish":
      finish(args);
      return 0;
    case "status":
      status();
      return 0;
    case "config":
      config(args);
      return 0;
    case "gate":
      await gate();
      return 0;
    case "stop-reminder":
      await stopReminder();
      return 0;
    case "guard":
      await guard();
      return 0;
    case "log":
      await log(args[args.indexOf("--tag") + 1] ?? "untagged");
      return 0;
    default:
      console.error(USAGE);
      return 2;
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof StirError || error instanceof GitError) {
    console.error(`stirctl: ${error.message}`);
    process.exitCode = 2;
  } else {
    throw error;
  }
}
