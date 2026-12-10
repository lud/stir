import { existsSync } from "node:fs";
import { repoRoot } from "./git.ts";
import { configFile, currentTree, readBatch, readConfig, readUserCheck, saveUserCheck } from "./state.ts";
import { runChecks } from "./verify.ts";

export type UserCheck =
  | { outcome: "not set up" }
  | { outcome: "batch in progress"; batch: string }
  | { outcome: "no checks" }
  | { outcome: "unchanged"; passed: boolean }
  | { outcome: "passed" }
  | { outcome: "failed"; problems: string[] };

export function userCheck(cwd: string, oncePerTree: boolean): UserCheck {
  const root = repoRoot(cwd);
  if (root === null || !existsSync(configFile(root))) return { outcome: "not set up" };
  const batch = readBatch(root);
  if (batch !== null) return { outcome: "batch in progress", batch: batch.batch };
  const checks = readConfig(root).userChecks;
  if (checks.length === 0) return { outcome: "no checks" };
  const last = readUserCheck(root);
  const unchanged = last !== null && JSON.stringify(last.checks) === JSON.stringify(checks) && last.tree === currentTree(root);
  if (unchanged && (last.passed || (oncePerTree && last.oncePerTree))) return { outcome: "unchanged", passed: last.passed };
  const { problems } = runChecks(checks, root);
  const passed = problems.length === 0;
  saveUserCheck(root, { checks, tree: currentTree(root), passed, oncePerTree });
  return passed ? { outcome: "passed" } : { outcome: "failed", problems };
}
