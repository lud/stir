import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { git } from "../src/git.ts";
import { CONFIG, exists, hook, hookLog, project, read, repo, started, stirctl, tempDir, write } from "./helpers.ts";

function counted(): { log: string; runs: () => string[] } {
  const log = join(tempDir(), "runs.log");
  return { log, runs: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []) };
}

function userConfig(log: string, extra: object = {}): object {
  return {
    ...CONFIG,
    userChecks: [
      { name: "first", run: `echo first >> ${log}; test ! -f broken.txt || { echo 'broken.txt is there'; exit 1; }` },
      { name: "second", run: `echo second >> ${log}` },
    ],
    ...extra,
  };
}

function stop(): object {
  return { hook_event_name: "Stop", stop_hook_active: false };
}

describe("user-check", () => {
  test("runs the user checks in order and prints OK", async () => {
    const { log, runs } = counted();
    const result = await stirctl(project(userConfig(log)), ["user-check"]);
    assert.deepEqual(result, { code: 0, stdout: "OK\n", stderr: "" });
    assert.deepEqual(runs(), ["first", "second"]);
  });

  test("stops at the first failing check, exits with 2 and prints it on stderr", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    const result = await stirctl(dir, ["user-check"]);
    assert.equal(result.code, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^FAILED\n\nThe check "first" failed \(`echo first >> .*`, exit code 1\):\nbroken\.txt is there\n$/);
    assert.deepEqual(runs(), ["first"]);
  });

  test("prints the stderr of every command of a failing check, in order with its stdout", async () => {
    const run = "echo out; echo early >&2 && echo late >&2 | cat; false # a comment";
    const result = await stirctl(project({ ...CONFIG, userChecks: [{ name: "chain", run }] }), ["user-check"]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /\(`echo out; .*`, exit code 1\):\nout\nearly\nlate\n$/);
  });

  test("does not run again on files unchanged since the checks passed", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    await stirctl(dir, ["user-check"]);
    const result = await stirctl(dir, ["user-check"]);
    assert.deepEqual(result, { code: 0, stdout: "OK: no change since the user checks passed\n", stderr: "" });
    assert.deepEqual(runs(), ["first", "second"]);
  });

  test("runs again after a change to a tracked file or a new untracked file", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    await stirctl(dir, ["user-check"]);
    write(dir, { "README.md": "changed\n" });
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK\n");
    write(dir, { "src/new.txt": "new\n" });
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK\n");
    assert.equal(runs().length, 6);
  });

  test("runs again when the checks change, the files being the same", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    await stirctl(dir, ["user-check"]);
    write(dir, { ".claude/stir.local.json": JSON.stringify(userConfig(log, { userChecks: [{ name: "other", run: `echo other >> ${log}` }] })) });
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK\n");
    assert.deepEqual(runs(), ["first", "second", "other"]);
  });

  test("records the files as they were before the checks: a file written during the run is checked on the next", async () => {
    const { log, runs } = counted();
    const dir = project({ ...CONFIG, userChecks: [{ name: "generate", run: `echo run >> ${log}; echo generated > generated.txt` }] });
    await stirctl(dir, ["user-check"]);
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK\n");
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK: no change since the user checks passed\n");
    assert.equal(runs().length, 2);
  });

  test("ignores the changes in the directory of the test lists", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    await stirctl(dir, ["user-check"]);
    write(dir, { ".stir/feature.md": "# Feature\n" });
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK: no change since the user checks passed\n");
    assert.equal(runs().length, 2);
  });

  test("checks every file when the directory of the test lists is the root of the repository", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log, { testListDir: "." }));
    await stirctl(dir, ["user-check"]);
    write(dir, { "feature.md": "# Feature\n" });
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK\n");
    assert.equal(runs().length, 4);
  });

  test("takes the implementer checks that passed before finish as passed user checks", async () => {
    const { log, runs } = counted();
    const config = { ...CONFIG, implementerChecks: [{ name: "impl", run: `echo impl >> ${log}` }] };
    const dir = await started(config);
    assert.equal((await stirctl(dir, ["verify"])).stdout, "OK\n");
    await stirctl(dir, ["finish", "feat: demo"]);
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK: no change since the user checks passed\n");
    assert.deepEqual(runs(), ["impl"]);
  });

  test("runs the user checks after finish when they differ from the implementer checks, or the code changed since verify", async () => {
    const { log, runs } = counted();
    const own = await started({ ...CONFIG, implementerChecks: [{ name: "impl", run: "true" }], userChecks: [{ name: "user", run: `echo user >> ${log}` }] });
    await stirctl(own, ["verify"]);
    await stirctl(own, ["finish", "feat: demo"]);
    assert.equal((await stirctl(own, ["user-check"])).stdout, "OK\n");
    const changed = await started({ ...CONFIG, implementerChecks: [{ name: "impl", run: `echo impl >> ${log}` }] });
    await stirctl(changed, ["verify"]);
    write(changed, { "src/late.txt": "late\n" });
    await stirctl(changed, ["commit-round", "late"]);
    await stirctl(changed, ["finish", "feat: demo"]);
    assert.equal((await stirctl(changed, ["user-check"])).stdout, "OK\n");
    assert.deepEqual(runs(), ["user", "impl", "impl"]);
  });

  test("reports a failure again on unchanged files", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    await stirctl(dir, ["user-check"]);
    assert.equal((await stirctl(dir, ["user-check"])).code, 2);
    assert.deepEqual(runs(), ["first", "first"]);
  });

  test("runs the implementer checks when userChecks is absent", async () => {
    const { log, runs } = counted();
    const dir = project({ ...CONFIG, implementerChecks: [{ name: "impl", run: `echo impl >> ${log}` }] });
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK\n");
    assert.deepEqual(runs(), ["impl"]);
  });

  test("runs nothing when userChecks is empty", async () => {
    const { log, runs } = counted();
    const dir = project({ ...CONFIG, implementerChecks: [{ name: "impl", run: `echo impl >> ${log}` }], userChecks: [] });
    assert.deepEqual(await stirctl(dir, ["user-check"]), { code: 0, stdout: "no user checks: `userChecks` is empty\n", stderr: "" });
    assert.deepEqual(runs(), []);
  });

  test("runs nothing while a batch is in progress", async () => {
    const { log, runs } = counted();
    const dir = await started(userConfig(log));
    const result = await stirctl(dir, ["user-check"]);
    assert.deepEqual(result, { code: 0, stdout: 'batch "demo" is in progress: the user checks do not run\n', stderr: "" });
    assert.deepEqual(runs(), []);
  });

  test("does nothing where stir is not set up, or outside a git repository", async () => {
    const expected = { code: 0, stdout: "stir is not set up in this project: nothing to check\n", stderr: "" };
    assert.deepEqual(await stirctl(repo(), ["user-check"]), expected);
    assert.deepEqual(await stirctl(tempDir(), ["user-check"]), expected);
  });

  test("exits with 1 on an invalid configuration", async () => {
    const result = await stirctl(project({ protected: ["test/**"], userChecks: "npm test" }), ["user-check"]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /^stirctl: .*\.claude\/stir\.json: "userChecks" must be a list of checks\n$/);
  });

  test("exits with 1 on a configuration that is not JSON", async () => {
    const dir = repo({ ".claude/stir.json": "{ nope" });
    const result = await stirctl(dir, ["user-check"]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /^stirctl: .*JSON/);
  });
});

describe("user-check-hook", () => {
  test("sends Claude back with the failure and the way out", async () => {
    const { log } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    const output = await hook(dir, "user-check-hook", stop());
    assert.equal(output?.decision, "block");
    assert.match(output?.reason ?? "", /^stir ran the user checks of this project .* and one failed\.\n\nThe check "first" failed/);
    assert.match(output?.reason ?? "", /broken\.txt is there\n\nFix it, then end your turn\. If it is not yours to fix now .*say so and end your turn/);
  });

  test("lets the next stop through on the same files, and logs the failure only", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    await hook(dir, "user-check-hook", stop());
    assert.equal(await hook(dir, "user-check-hook", { ...stop(), stop_hook_active: true }), null);
    assert.deepEqual(runs(), ["first"]);
    assert.deepEqual(hookLog(dir).map((entry) => entry.decision), ["failed"]);
  });

  test("lets the next stop through when the failing check writes files", async () => {
    const { log, runs } = counted();
    const dir = project({ ...CONFIG, userChecks: [{ name: "report", run: `echo run >> ${log}; date +%N > report.txt; exit 1` }] });
    assert.equal((await hook(dir, "user-check-hook", stop()))?.decision, "block");
    assert.equal(await hook(dir, "user-check-hook", stop()), null);
    assert.equal(runs().length, 1);
  });

  test("blocks again once the files change", async () => {
    const { log } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    await hook(dir, "user-check-hook", stop());
    write(dir, { "README.md": "changed\n" });
    assert.equal((await hook(dir, "user-check-hook", stop()))?.decision, "block");
  });

  test("blocks on a failure that stirctl user-check found", async () => {
    const { log } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    await stirctl(dir, ["user-check"]);
    assert.equal((await hook(dir, "user-check-hook", stop()))?.decision, "block");
  });

  test("runs stirctl user-check again on a failure the hook reported", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    await hook(dir, "user-check-hook", stop());
    assert.equal((await stirctl(dir, ["user-check"])).code, 2);
    assert.deepEqual(runs(), ["first", "first"]);
  });

  test("says nothing when the checks pass", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    assert.equal(await hook(dir, "user-check-hook", stop()), null);
    assert.deepEqual(runs(), ["first", "second"]);
    assert.deepEqual(hookLog(dir), []);
  });

  test("says nothing while a batch is in progress", async () => {
    const { log, runs } = counted();
    const dir = await started(userConfig(log));
    assert.equal(await hook(dir, "user-check-hook", stop()), null);
    assert.deepEqual(runs(), []);
  });

  test("says nothing of an invalid configuration while a batch is in progress", async () => {
    const dir = await started();
    write(dir, { ".claude/stir.json": "{" });
    assert.equal(await hook(dir, "user-check-hook", stop()), null);
  });

  test("leaves a project without stir untouched", async () => {
    const dir = repo();
    assert.equal(await hook(dir, "user-check-hook", stop()), null);
    assert.equal(existsSync(join(dir, ".git", "stir")), false);
  });

  test("tells the user when the checks cannot run", async () => {
    const dir = project({ protected: ["test/**"], userChecks: "npm test" });
    const output = await hook(dir, "user-check-hook", stop());
    assert.match(output?.systemMessage ?? "", /^stir: the user checks could not run: .*"userChecks" must be a list of checks$/);
  });
});

async function switched(dir: string, args?: string): Promise<string> {
  const input = { hook_event_name: "UserPromptExpansion", command_name: "stir:user-check", command_args: args };
  const output = await hook(dir, "user-check-switch", input);
  assert.equal(output?.decision, "block");
  return output?.reason ?? "";
}

describe("user-check-switch", () => {
  test("off stops the checks at the end of a turn, on runs them again", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    write(dir, { "broken.txt": "x\n" });
    assert.match(await switched(dir, "off"), /^User checks: off\./);
    assert.equal(await hook(dir, "user-check-hook", stop()), null);
    assert.deepEqual(runs(), []);
    assert.equal(await switched(dir, " on "), "User checks: on. They run when Claude ends a turn.");
    assert.equal((await hook(dir, "user-check-hook", stop()))?.decision, "block");
  });

  test("switches the whole repository from a subdirectory", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    write(dir, { "src/a.txt": "a\n" });
    await switched(join(dir, "src"), "off");
    assert.equal(exists(dir, ".stir/state.json"), true);
    assert.equal(await hook(dir, "user-check-hook", stop()), null);
    assert.deepEqual(runs(), []);
  });

  test("keeps the state in the configured directory of the test lists", async () => {
    const dir = project({ ...CONFIG, testListDir: "docs/cases" });
    await switched(dir, "off");
    assert.deepEqual(JSON.parse(read(dir, "docs/cases/state.json")), { userChecks: "off" });
    assert.equal(exists(dir, ".stir"), false);
  });

  test("keeps the rest of the state", async () => {
    const dir = project();
    write(dir, { ".stir/state.json": JSON.stringify({ other: 1 }) });
    await switched(dir, "off");
    assert.deepEqual(JSON.parse(read(dir, ".stir/state.json")), { other: 1, userChecks: "off" });
    await switched(dir, "on");
    assert.deepEqual(JSON.parse(read(dir, ".stir/state.json")), { other: 1 });
  });

  test("has git ignore the state, without a warning", async () => {
    const dir = project();
    assert.doesNotMatch(await switched(dir, "off"), /WARNING/);
    assert.equal(git(["status", "--porcelain"], dir), "");
  });

  test("warns while off when git does not ignore the state", async () => {
    const dir = project({ ...CONFIG, testListDir: "docs/cases" });
    write(dir, { "docs/cases/.gitignore": "*.log\n" });
    const warning = /`\/stir:user-check on`\.\n\u001b\[1;33m⚠ WARNING: git does not ignore `docs\/cases\/state\.json`\. .*: add it to \.gitignore\.\u001b\[0m$/;
    assert.match(await switched(dir, "off"), warning);
    assert.match(await switched(dir), warning);
    assert.doesNotMatch(await switched(dir, "on"), /WARNING/);
    write(dir, { ".gitignore": "docs/cases/\n" });
    assert.doesNotMatch(await switched(dir, "off"), /WARNING/);
  });

  test("does not warn when the state is outside the repository", async () => {
    const dir = project({ ...CONFIG, testListDir: tempDir() });
    assert.match(await switched(dir, "off"), /^User checks: off\./);
    assert.doesNotMatch(await switched(dir), /WARNING/);
  });

  test("says which file to remove when the state cannot be read", async () => {
    const dir = project();
    write(dir, { ".stir/state.json": "{" });
    assert.match(await switched(dir, "off"), /^The user checks could not be switched: .*\.stir\/state\.json cannot be read, remove it to start from an empty state: SyntaxError/);
  });

  test("can be turned off or on twice", async () => {
    const dir = project();
    await switched(dir, "off");
    assert.match(await switched(dir, "off"), /^User checks: off\./);
    await switched(dir, "on");
    assert.match(await switched(dir, "on"), /^User checks: on\./);
  });

  test("shows the state without an argument, changing nothing", async () => {
    const dir = project();
    assert.match(await switched(dir), /^User checks: on\./);
    assert.equal(exists(dir, ".stir"), false);
    await switched(dir, "off");
    assert.match(await switched(dir, ""), /^User checks: off\./);
    assert.equal(exists(dir, ".stir/state.json"), true);
  });

  test("refuses another argument, changing nothing", async () => {
    const dir = project();
    assert.equal(await switched(dir, "stop"), 'Unknown argument "stop". Usage: /stir:user-check [off|on]');
    assert.equal(exists(dir, ".stir"), false);
  });

  test("says when the configuration has no user checks", async () => {
    assert.match(await switched(project({ ...CONFIG, userChecks: [] }), "on"), /^User checks: on, but the configuration has none/);
  });

  test("changes nothing where stir is not set up, or outside a git repository", async () => {
    for (const dir of [repo(), tempDir()]) {
      assert.match(await switched(dir, "off"), /^stir is not set up in this project/);
      assert.equal(exists(dir, ".stir"), false);
    }
  });

  test("says why it cannot switch on an invalid configuration", async () => {
    const dir = project();
    write(dir, { ".claude/stir.json": "{" });
    assert.match(await switched(dir, "off"), /^The user checks could not be switched: .*JSON/);
  });

  test("leaves stirctl user-check running the checks", async () => {
    const { log, runs } = counted();
    const dir = project(userConfig(log));
    await switched(dir, "off");
    assert.equal((await stirctl(dir, ["user-check"])).stdout, "OK\n");
    assert.deepEqual(runs(), ["first", "second"]);
  });
});
