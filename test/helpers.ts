import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { after } from "node:test";
import { git } from "../src/git.ts";
import { run } from "../src/main.ts";

Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  LC_ALL: "C",
  LANGUAGE: "",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
});

const created: string[] = [];
after(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

export function tempDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "stir-test-")));
  created.push(dir);
  return dir;
}

export function write(dir: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

export function read(dir: string, path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

export function exists(dir: string, path: string): boolean {
  return existsSync(join(dir, path));
}

export function repo(files: Record<string, string> = { "README.md": "demo\n" }): string {
  const dir = tempDir();
  git(["init", "-q", "-b", "main"], dir);
  write(dir, files);
  git(["add", "-A"], dir);
  git(["commit", "-q", "-m", "init"], dir);
  return dir;
}

export const CONFIG = {
  protected: ["test/**"],
  listTests: "cat names.txt",
  implementerChecks: [{ name: "done", run: "test -f src/done.txt || { echo 'src/done.txt is missing'; exit 1; }" }],
};

export function project(config: object = CONFIG): string {
  return repo({ "README.md": "demo\n", ".claude/stir.json": JSON.stringify(config) });
}

export function head(dir: string, rev = "HEAD"): string {
  return git(["rev-parse", rev], dir).trim();
}

export function branch(dir: string): string {
  return git(["branch", "--show-current"], dir).trim();
}

export type Result = { code: number; stdout: string; stderr: string };

export async function stirctl(cwd: string, argv: string[], stdin = ""): Promise<Result> {
  let stdout = "";
  let stderr = "";
  const code = await run(argv, {
    cwd,
    stdin: Readable.from(stdin === "" ? [] : [Buffer.from(stdin)]),
    stdout: { write: (text: string) => (stdout += text) },
    stderr: { write: (text: string) => (stderr += text) },
  });
  return { code, stdout, stderr };
}

export async function started(config: object = CONFIG): Promise<string> {
  const dir = project(config);
  git(["switch", "-q", "-c", "stir/demo"], dir);
  write(dir, { "test/a.test": "a\n", "names.txt": "first\nsecond\n" });
  const result = await stirctl(dir, ["baseline", "demo"]);
  if (result.code !== 0) throw new Error(`baseline failed: ${result.stderr}`);
  return dir;
}

export type HookOutput = {
  hookSpecificOutput?: { hookEventName: string; permissionDecision: string; permissionDecisionReason: string };
  systemMessage?: string;
  decision?: string;
  reason?: string;
};

export async function hook(cwd: string, name: string, input: object): Promise<HookOutput | null> {
  const result = await stirctl(cwd, [name], JSON.stringify({ cwd, ...input }));
  if (result.code !== 0) throw new Error(`${name} exited with ${result.code}: ${result.stderr}`);
  return result.stdout === "" ? null : (JSON.parse(result.stdout) as HookOutput);
}

export function handback(message: string, input: object = {}): object {
  return {
    hook_event_name: "PreToolUse",
    tool_name: "SubagentHandback",
    agent_type: "stir:implementer",
    agent_id: "agent-1",
    tool_input: { message },
    ...input,
  };
}

export function hookLog(dir: string): Record<string, unknown>[] {
  const file = join(dir, ".git", "stir", "hooks.log");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

export function lastDecision(dir: string): unknown {
  return hookLog(dir).at(-1)?.decision;
}
