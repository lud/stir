import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

export type RunResult = { code: number; stdout: string; stderr: string };

export function run(cmd: string, args: string[], cwd: string, env?: Record<string, string>): RunResult {
  const result = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: env ? { ...process.env, ...env } : process.env,
  });
  if (result.error) {
    return { code: 127, stdout: "", stderr: String(result.error) };
  }
  return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
}

export function sh(command: string, cwd: string): RunResult {
  const result = spawnSync("sh", ["-c", `exec 2>&1\n${command}`], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: result.status ?? 1, stdout: result.stdout ?? "", stderr: "" };
}

export class GitError extends Error {}

export function git(args: string[], cwd: string, env?: Record<string, string>): string {
  const result = run("git", args, cwd, env);
  if (result.code !== 0) {
    throw new GitError(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

export function gitOk(args: string[], cwd: string): boolean {
  return run("git", args, cwd).code === 0;
}

export function repoRoot(cwd: string): string | null {
  const result = run("git", ["rev-parse", "--show-toplevel"], cwd);
  return result.code === 0 ? result.stdout.trim() : null;
}

export function gitDir(cwd: string): string {
  return git(["rev-parse", "--absolute-git-dir"], cwd).trim();
}

export function lines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

export function excluding(path: string, cwd: string): string[] {
  return gitOk(["check-ignore", "-q", "--", path], cwd) ? [] : [`:(exclude)${path}`];
}

export function workTree(cwd: string, exclude: string[] = []): string {
  const dir = gitDir(cwd);
  const scratch = mkdtempSync(join(dir, "stir-tree-"));
  const index = join(scratch, "index");
  try {
    if (existsSync(join(dir, "index"))) copyFileSync(join(dir, "index"), index);
    const env = { GIT_INDEX_FILE: index };
    git(["add", "-A", "--", ".", ...exclude.flatMap((path) => excluding(path, cwd))], cwd, env);
    return git(["write-tree"], cwd, env).trim();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
