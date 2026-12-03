import { spawnSync } from "node:child_process";

export type RunResult = { code: number; stdout: string; stderr: string };

export function run(cmd: string, args: string[], cwd: string): RunResult {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) {
    return { code: 127, stdout: "", stderr: String(result.error) };
  }
  return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
}

export function sh(command: string, cwd: string): RunResult {
  const result = spawnSync("sh", ["-c", `${command} 2>&1`], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: result.status ?? 1, stdout: result.stdout ?? "", stderr: "" };
}

export class GitError extends Error {}

export function git(args: string[], cwd: string): string {
  const result = run("git", args, cwd);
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
