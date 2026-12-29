import { existsSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { gitOk, repoRoot } from "./git.ts";
import type { Config } from "./state.ts";
import {
  configFile,
  currentTree,
  readBatch,
  readChecks,
  readConfig,
  readUserCheck,
  saveUserCheck,
  switchUserChecks,
  userChecksOff,
  userChecksOffFile,
} from "./state.ts";
import { runChecks } from "./verify.ts";

const BOLD_YELLOW = "\u001b[1;33m";
const RESET = "\u001b[0m";

export type UserCheck =
  | { outcome: "not set up" }
  | { outcome: "batch in progress"; batch: string }
  | { outcome: "no checks" }
  | { outcome: "unchanged" }
  | { outcome: "passed" }
  | { outcome: "failed"; problems: string[] };

function insideRoot(path: string): boolean {
  return path !== "" && !path.startsWith("..") && !isAbsolute(path);
}

function checkedTree(root: string, config: Config): string {
  const lists = relative(root, resolve(root, config.testListDir));
  return currentTree(root, insideRoot(lists) ? [lists] : []);
}

export function userCheck(cwd: string, requireFileChange: boolean): UserCheck {
  const root = repoRoot(cwd);
  if (root === null || !existsSync(configFile(root))) return { outcome: "not set up" };
  const batch = readBatch(root);
  if (batch !== null) return { outcome: "batch in progress", batch: batch.batch };
  const config = readConfig(root);
  const checks = config.userChecks;
  if (checks.length === 0) return { outcome: "no checks" };
  const tree = checkedTree(root, config);
  const last = readUserCheck(root);
  const unchanged = last !== null && JSON.stringify(last.checks) === JSON.stringify(checks) && last.tree === tree;
  if (unchanged && (last.passed || (requireFileChange && last.requireFileChange))) return { outcome: "unchanged" };
  const { problems } = runChecks(checks, root);
  const passed = problems.length === 0;
  saveUserCheck(root, { checks, tree: passed ? tree : checkedTree(root, config), passed, requireFileChange });
  return passed ? { outcome: "passed" } : { outcome: "failed", problems };
}

export function skippedAtStop(cwd: string): boolean {
  const root = repoRoot(cwd);
  return root !== null && existsSync(configFile(root)) && readBatch(root) === null && userChecksOff(root);
}

function committableWarning(root: string): string {
  const marker = relative(root, userChecksOffFile(root));
  if (!insideRoot(marker) || gitOk(["check-ignore", "-q", "--", marker], root)) return "";
  return `\n${BOLD_YELLOW}⚠ WARNING: git does not ignore \`${marker}\`. Committed, it turns the checks off for everyone: add it to .gitignore.${RESET}`;
}

export function switchReport(cwd: string, state: string): string {
  const root = repoRoot(cwd);
  if (root === null || !existsSync(configFile(root))) return "stir is not set up in this project: there are no user checks to switch.";
  if (state === "on" || state === "off") switchUserChecks(root, state);
  else if (state !== "") return `Unknown argument "${state}". Usage: /stir:user-check [off|on]`;
  if (userChecksOff(root)) {
    return (
      "User checks: off. They do not run when Claude ends a turn, in every session here, until `/stir:user-check on`." +
      committableWarning(root)
    );
  }
  if (readConfig(root).userChecks.length === 0) return "User checks: on, but the configuration has none: `userChecks` is empty.";
  return "User checks: on. They run when Claude ends a turn.";
}

export function carryImplementerChecks(root: string): void {
  const config = readConfig(root);
  if (JSON.stringify(config.userChecks) !== JSON.stringify(config.implementerChecks)) return;
  if (readChecks(root, "implementer")?.tree !== currentTree(root)) return;
  saveUserCheck(root, { checks: config.userChecks, tree: checkedTree(root, config), passed: true, requireFileChange: false });
}
