import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, test } from "node:test";
import { run as runCommand } from "../src/git.ts";
import { project, repo, started, stirctl, tempDir, write } from "./helpers.ts";

const STIRCTL = join(import.meta.dirname, "..", "bin", "stirctl");

describe("arguments", () => {
  for (const argv of [[], ["nope"], ["toString"]]) {
    test(`prints the usage for ${JSON.stringify(argv)}`, async () => {
      const result = await stirctl(repo(), argv);
      assert.equal(result.code, 2);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /^Usage: stirctl <command>\n\n {2}baseline <batch>/);
    });
  }

  test("refuses an unknown option, with the usage", async () => {
    const result = await stirctl(repo(), ["status", "--baseline", "x"]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^stirctl: Unknown option '--baseline'.*\n\nUsage: stirctl <command>/);
  });

  test("refuses an option without its value", async () => {
    const result = await stirctl(repo(), ["verify", "--baseline"]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^stirctl: Option '--baseline <value>' argument missing/);
  });

  test("takes a message starting with a dash after --", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    assert.equal((await stirctl(dir, ["commit-round", "--", "-x", "round"])).code, 0);
  });
});

describe("errors", () => {
  test("outside a git repository", async () => {
    for (const command of ["baseline demo", "verify", "commit-round x", "finish x", "status", "config"]) {
      const result = await stirctl(tempDir(), command.split(" "));
      assert.deepEqual(result, { code: 2, stdout: "", stderr: "stirctl: not in a git repository\n" }, command);
    }
  });

  test("a failing git command", async () => {
    const dir = await started();
    write(dir, { ".git/index.lock": "" });
    write(dir, { "src/done.txt": "done\n" });
    const result = await stirctl(dir, ["commit-round", "x"]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^stirctl: git add -A -- \. :\(exclude\)\.claude\/stir\.local\.json failed: fatal: Unable to create/);
  });

  test("an unexpected error is thrown", async () => {
    const dir = project();
    write(dir, { ".claude/stir.json": "{" });
    await assert.rejects(stirctl(dir, ["config"]), SyntaxError);
  });

  test("a command that cannot start", () => {
    const result = runCommand("stir-no-such-command", [], tempDir());
    assert.equal(result.code, 127);
    assert.match(result.stderr, /ENOENT/);
  });
});

describe("bin/stirctl", () => {
  const exec = (cwd: string, args: string[], input = "") =>
    spawnSync(STIRCTL, args, { cwd, input, encoding: "utf8" });

  test("runs a command and exits with its code", () => {
    const dir = project();
    const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).stdout.trim();
    const failing = exec(dir, ["verify", "--baseline", head]);
    assert.equal(failing.status, 1);
    assert.match(failing.stdout, /^FAILED\n/);
    write(dir, { "src/done.txt": "done\n" });
    const passing = exec(dir, ["verify", "--baseline", head]);
    assert.deepEqual([passing.status, passing.stdout], [0, "OK\n"]);
  });

  test("exits with 2 and the message on stderr on an error", () => {
    const result = exec(tempDir(), ["status"]);
    assert.equal(result.status, 2);
    assert.equal(result.stderr, "stirctl: not in a git repository\n");
  });

  test("exits with 2 and the usage on stderr without a command", () => {
    const result = exec(tempDir(), []);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^Usage: stirctl <command>/);
  });

  test("reads the hook input on stdin", () => {
    const dir = repo();
    const input = JSON.stringify({ tool_name: "Bash", agent_type: "stir:implementer", tool_input: { command: "git push" }, cwd: dir });
    const result = exec(dir, ["guard"], input);
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, "deny");
  });

  test("runs through a symbolic link, as on the PATH", () => {
    const dir = tempDir();
    spawnSync("ln", ["-s", STIRCTL, join(dir, "stirctl")]);
    const result = spawnSync(join(dir, "stirctl"), [], { cwd: dir, encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^Usage: stirctl <command>/);
  });
});
