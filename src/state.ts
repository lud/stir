import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { git, gitDir, gitOk, repoRoot, workTree } from "./git.ts";

export type Contract = {
  baseline: string;
  tests: string[];
  protect: string[];
};

export type BatchState = Contract & {
  batch: string;
  branch: string;
  base: string;
};

export type Check = { name: string; run: string };

export type CheckOutput = Check & { output: string };

export type CheckKind = "test-writer" | "implementer";

export type SavedChecks = { tree: string; outputs: CheckOutput[] };

export type UserCheckRun = { checks: Check[]; tree: string; passed: boolean; requireFileChange: boolean };

export type Role = "implementer" | "test writer";

export type Store = { userChecks?: "off"; agents?: Record<string, { role: Role; session: string }> };

export const LOCAL_CONFIG_PATH = ".claude/stir.local.json";

export type Config = {
  protected: string[];
  listTests?: string;
  implementerChecks: Check[];
  testWriterChecks: Check[];
  userChecks: Check[];
  minReviewRounds: number;
  maxReviewRounds: number;
  maxListReviewRounds: number;
  testListDir: string;
};

export const DEFAULTS = { minReviewRounds: 1, maxReviewRounds: 5, maxListReviewRounds: 3, testListDir: ".stir" };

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

function batchFile(cwd: string): string {
  return join(stateDir(cwd), "batch.json");
}

export function readBatch(cwd: string): BatchState | null {
  const file = batchFile(cwd);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as BatchState;
}

export function writeBatch(cwd: string, state: BatchState): void {
  mkdirSync(stateDir(cwd), { recursive: true });
  writeFileSync(batchFile(cwd), JSON.stringify(state, null, 2) + "\n");
}

function checksFile(cwd: string, kind: CheckKind): string {
  return join(stateDir(cwd), "checks", `${kind}.json`);
}

export function currentTree(cwd: string, exclude: string[] = []): string {
  return workTree(cwd, [LOCAL_CONFIG_PATH, ...exclude]);
}

export function saveChecks(cwd: string, kind: CheckKind, outputs: CheckOutput[]): void {
  const file = checksFile(cwd, kind);
  mkdirSync(join(stateDir(cwd), "checks"), { recursive: true });
  const saved: SavedChecks = { tree: currentTree(cwd), outputs };
  writeFileSync(file, JSON.stringify(saved, null, 2) + "\n");
}

export function readChecks(cwd: string, kind: CheckKind): SavedChecks | null {
  const file = checksFile(cwd, kind);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as SavedChecks;
}

function userCheckFile(cwd: string): string {
  return join(stateDir(cwd), "user-check.json");
}

export function saveUserCheck(cwd: string, run: UserCheckRun): void {
  mkdirSync(stateDir(cwd), { recursive: true });
  writeFileSync(userCheckFile(cwd), JSON.stringify(run, null, 2) + "\n");
}

export function readUserCheck(cwd: string): UserCheckRun | null {
  const file = userCheckFile(cwd);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as UserCheckRun;
}

function listDir(root: string): string {
  return resolve(root, readConfig(root).testListDir);
}

export function insideRoot(root: string, path: string): boolean {
  const fromRoot = relative(root, path);
  return fromRoot !== "" && !fromRoot.startsWith("..") && !isAbsolute(fromRoot);
}

// A directory holding files of the project keeps its new files visible to git.
export function ignoreListDir(root: string): void {
  const dir = listDir(root);
  const file = join(dir, ".gitignore");
  if (existsSync(file) || !insideRoot(root, dir) || git(["ls-files", "--", dir], root) !== "") return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, "*\n");
}

export function storeFile(root: string): string {
  return join(listDir(root), "state.json");
}

export function storeCommittable(root: string): boolean {
  const file = storeFile(root);
  return insideRoot(root, file) && !gitOk(["check-ignore", "-q", "--", file], root);
}

export function readStore(root: string): Store {
  const file = storeFile(root);
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Store;
  } catch (error) {
    throw new StirError(`${file} cannot be read, remove it to start from an empty state: ${String(error)}`);
  }
}

export function writeStore(root: string, store: Store): void {
  const file = storeFile(root);
  mkdirSync(dirname(file), { recursive: true });
  ignoreListDir(root);
  const written = `${file}.${process.pid}`;
  writeFileSync(written, JSON.stringify(store, null, 2) + "\n");
  renameSync(written, file);
}

export function userChecksOff(root: string): boolean {
  return readStore(root).userChecks === "off";
}

export function switchUserChecks(root: string, state: "on" | "off"): void {
  const { userChecks = "on", ...store } = readStore(root);
  if (state === userChecks) return;
  writeStore(root, state === "off" ? { ...store, userChecks: "off" } : store);
}

export function recordAgent(root: string, id: string, role: Role, session: string): void {
  ignoreListDir(root);
  if (storeCommittable(root)) throw new StirError(`git does not ignore ${storeFile(root)}`);
  const store = readStore(root);
  const agents = Object.entries(store.agents ?? {}).filter(([, agent]) => agent.session === session);
  writeStore(root, { ...store, agents: { ...Object.fromEntries(agents), [id]: { role, session } } });
}

export function recordedRole(root: string, id: string): Role | null {
  return readStore(root).agents?.[id]?.role ?? null;
}

export function clearBatch(cwd: string): void {
  rmSync(batchFile(cwd), { force: true });
  rmSync(join(stateDir(cwd), "checks"), { recursive: true, force: true });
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
  const config = JSON.parse(readFileSync(file, "utf8")) as Partial<Config> & { checks?: unknown; startChecks?: unknown };
  if (config.checks !== undefined) {
    throw new StirError(`${file}: "checks" is now "implementerChecks": please rename it`);
  }
  if (config.startChecks !== undefined) {
    throw new StirError(`${file}: "startChecks" is now "testWriterChecks": please rename it`);
  }
  if (!Array.isArray(config.protected) || config.protected.length === 0) {
    throw new StirError(`${file}: "protected" must list at least one glob`);
  }
  const minReviewRounds = config.minReviewRounds ?? DEFAULTS.minReviewRounds;
  const maxReviewRounds = config.maxReviewRounds ?? DEFAULTS.maxReviewRounds;
  if (!Number.isInteger(minReviewRounds) || minReviewRounds < 1 || !Number.isInteger(maxReviewRounds) || maxReviewRounds < minReviewRounds) {
    throw new StirError(`${file}: "minReviewRounds" must be an integer of at least 1, "maxReviewRounds" one of at least "minReviewRounds"`);
  }
  const maxListReviewRounds = config.maxListReviewRounds ?? DEFAULTS.maxListReviewRounds;
  if (!Number.isInteger(maxListReviewRounds) || maxListReviewRounds < 1) {
    throw new StirError(`${file}: "maxListReviewRounds" must be an integer of at least 1`);
  }
  if (config.userChecks !== undefined && !Array.isArray(config.userChecks)) {
    throw new StirError(`${file}: "userChecks" must be a list of checks`);
  }
  const testListDir = config.testListDir ?? DEFAULTS.testListDir;
  if (typeof testListDir !== "string" || testListDir.trim() === "") {
    throw new StirError(`${file}: "testListDir" must be a path`);
  }
  const implementerChecks = config.implementerChecks ?? [];
  return {
    protected: config.protected,
    listTests: config.listTests,
    implementerChecks,
    testWriterChecks: config.testWriterChecks ?? [],
    userChecks: config.userChecks ?? implementerChecks,
    minReviewRounds,
    maxReviewRounds,
    maxListReviewRounds,
    testListDir,
  };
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
