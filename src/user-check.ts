import { existsSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { repoRoot } from "./git.ts";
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
} from "./state.ts";
import { runChecks } from "./verify.ts";

export type UserCheck =
  | { outcome: "not set up" }
  | { outcome: "batch in progress"; batch: string }
  | { outcome: "no checks" }
  | { outcome: "unchanged" }
  | { outcome: "passed" }
  | { outcome: "failed"; problems: string[] };

function checkedTree(root: string, config: Config): string {
  const lists = relative(root, resolve(root, config.testListDir));
  const insideRoot = lists !== "" && !lists.startsWith("..") && !isAbsolute(lists);
  return currentTree(root, insideRoot ? [lists] : []);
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

export function switchReport(cwd: string, state: string): string {
  const root = repoRoot(cwd);
  if (root === null || !existsSync(configFile(root))) return "stir is not set up in this project: there are no user checks to switch.";
  if (state === "on" || state === "off") switchUserChecks(root, state);
  else if (state !== "") return `Unknown argument "${state}". Usage: /stir:user-check [off|on]`;
  if (userChecksOff(root)) {
    return "User checks: off. They do not run when Claude ends a turn, in every session here, until `/stir:user-check on`.";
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
