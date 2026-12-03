import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitDir, repoRoot } from "./git.ts";

export type ItemState = {
  item: string;
  branch: string;
  base: string;
  baseline: string;
  tests: string[];
};

export type Check = { name: string; run: string };

export type Config = {
  protected: string[];
  listTests?: string;
  implementerChecks: Check[];
  startChecks: Check[];
  minReviewRounds: number;
  maxReviewRounds: number;
};

export const DEFAULTS = { minReviewRounds: 2, maxReviewRounds: 5 };

export function configFile(cwd: string): string {
  const root = repoRoot(cwd);
  if (root === null) throw new StirError("not in a git repository");
  const local = join(root, ".claude", "stir.local.json");
  return existsSync(local) ? local : join(root, ".claude", "stir.json");
}

export class StirError extends Error {}

export function stateDir(cwd: string): string {
  return join(gitDir(cwd), "stir");
}

function itemFile(cwd: string): string {
  return join(stateDir(cwd), "item.json");
}

export function readItem(cwd: string): ItemState | null {
  const file = itemFile(cwd);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as ItemState;
}

export function writeItem(cwd: string, state: ItemState): void {
  mkdirSync(stateDir(cwd), { recursive: true });
  writeFileSync(itemFile(cwd), JSON.stringify(state, null, 2) + "\n");
}

export function clearItem(cwd: string): void {
  rmSync(itemFile(cwd), { force: true });
  rmSync(join(stateDir(cwd), "agents"), { recursive: true, force: true });
}

export function readCounter(cwd: string, agentId: string, name: string): number {
  const file = join(stateDir(cwd), "agents", agentId, name);
  if (!existsSync(file)) return 0;
  return Number(readFileSync(file, "utf8").trim()) || 0;
}

export function writeCounter(cwd: string, agentId: string, name: string, value: number): void {
  const dir = join(stateDir(cwd), "agents", agentId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), `${value}\n`);
}

export function readConfig(cwd: string): Config {
  const file = configFile(cwd);
  if (!existsSync(file)) throw new StirError(`no configuration: ${file} is missing, run /stir:setup`);
  const config = JSON.parse(readFileSync(file, "utf8")) as Partial<Config> & { checks?: unknown };
  if (config.checks !== undefined) {
    throw new StirError(`${file}: "checks" is now "implementerChecks": rename it`);
  }
  if (!Array.isArray(config.protected) || config.protected.length === 0) {
    throw new StirError(`${file}: "protected" must list at least one glob`);
  }
  const minReviewRounds = config.minReviewRounds ?? DEFAULTS.minReviewRounds;
  const maxReviewRounds = config.maxReviewRounds ?? DEFAULTS.maxReviewRounds;
  if (!Number.isInteger(minReviewRounds) || minReviewRounds < 1 || !Number.isInteger(maxReviewRounds) || maxReviewRounds < minReviewRounds) {
    throw new StirError(`${file}: "minReviewRounds" must be an integer of at least 1, "maxReviewRounds" one of at least "minReviewRounds"`);
  }
  return { protected: config.protected, listTests: config.listTests, implementerChecks: config.implementerChecks ?? [], startChecks: config.startChecks ?? [], minReviewRounds, maxReviewRounds };
}

export function logHook(cwd: string, entry: Record<string, unknown>): void {
  let dir: string;
  try {
    dir = stateDir(cwd);
  } catch {
    dir = process.env.CLAUDE_PLUGIN_DATA ?? "/tmp";
  }
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "hooks.log"), JSON.stringify({ time: new Date().toISOString(), ...entry }) + "\n");
}
