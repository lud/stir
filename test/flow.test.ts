import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { git } from "../src/git.ts";
import { readItem } from "../src/state.ts";
import { branch, CONFIG, exists, head, project, repo, started, stirctl, tempDir, write } from "./helpers.ts";

describe("start", () => {
  test("commits the tests on stir/<item> and records the baseline", async () => {
    const dir = project();
    const base = head(dir);
    write(dir, { "test/a.test": "a\n", "names.txt": "first\nsecond\nfirst\n" });
    const result = await stirctl(dir, ["start", "demo"]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(branch(dir), "stir/demo");
    assert.equal(git(["log", "-1", "--format=%s"], dir).trim(), "test(demo): add the tests");
    assert.deepEqual(readItem(dir), { item: "demo", branch: "stir/demo", base, baseline: head(dir), tests: ["first", "second"] });
    assert.match(result.stdout, /tests listed: 2\n/);
    assert.match(result.stdout, new RegExp(`stirctl verify --baseline ${head(dir)}`));
    assert.match(result.stdout, new RegExp(`${base.slice(0, 12)}\\.\\.HEAD`));
  });

  test("says the test list is not available without listTests", async () => {
    const dir = project({ protected: ["test/**"] });
    write(dir, { "test/a.test": "a\n" });
    const result = await stirctl(dir, ["start", "demo"]);
    assert.match(result.stdout, /tests listed: not available/);
    assert.deepEqual(readItem(dir)?.tests, []);
  });

  test("leaves stir.local.json out of the commit", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n", ".claude/stir.local.json": JSON.stringify(CONFIG) });
    await stirctl(dir, ["start", "demo"]);
    assert.equal(git(["status", "--porcelain"], dir).trim(), "?? .claude/stir.local.json");
  });

  test("again, commits the changed tests only and moves the baseline", async () => {
    const dir = await started();
    const before = readItem(dir)!;
    write(dir, { "test/b.test": "b\n", "src/code.txt": "code\n", "names.txt": "first\nsecond\nthird\n" });
    const result = await stirctl(dir, ["start", "demo"]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(git(["log", "-1", "--format=%s"], dir).trim(), "test(demo): update the tests");
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir).trim(), "test/b.test");
    assert.deepEqual(readItem(dir), { ...before, baseline: head(dir), tests: ["first", "second", "third"] });
  });

  test("again with no change to the tests, keeps the baseline", async () => {
    const dir = await started();
    const before = readItem(dir);
    write(dir, { "src/code.txt": "code\n" });
    assert.equal((await stirctl(dir, ["start", "demo"])).code, 0);
    assert.deepEqual(readItem(dir), before);
  });

  for (const name of ["", "Demo", "de_mo", "de mo"]) {
    test(`refuses the item name ${JSON.stringify(name)}`, async () => {
      const result = await stirctl(project(), name === "" ? ["start"] : ["start", name]);
      assert.equal(result.code, 2);
      assert.match(result.stderr, /start needs an item name in kebab-case/);
    });
  }

  test("refuses another item while one is in progress", async () => {
    const result = await stirctl(await started(), ["start", "other"]);
    assert.equal(result.code, 2);
    assert.equal(result.stderr, 'stirctl: item "demo" is in progress: finish it first\n');
  });

  test("refuses a repository with no commit", async () => {
    const dir = tempDir();
    git(["init", "-q", "-b", "main"], dir);
    write(dir, { ".claude/stir.json": JSON.stringify(CONFIG) });
    const result = await stirctl(dir, ["start", "demo"]);
    assert.equal(result.stderr, "stirctl: the repository has no commit yet\n");
  });

  test("refuses to resume from another branch", async () => {
    const dir = await started();
    git(["switch", "-q", "main"], dir);
    const result = await stirctl(dir, ["start", "demo"]);
    assert.equal(result.stderr, "stirctl: switch back to stir/demo first\n");
  });

  test("refuses an existing branch", async () => {
    const dir = project();
    git(["branch", "stir/demo"], dir);
    write(dir, { "test/a.test": "a\n" });
    const result = await stirctl(dir, ["start", "demo"]);
    assert.equal(result.stderr, "stirctl: branch stir/demo already exists\n");
  });

  test("refuses to start with nothing to commit, before creating the branch", async () => {
    const dir = project();
    write(dir, { ".claude/stir.local.json": JSON.stringify(CONFIG) });
    const result = await stirctl(dir, ["start", "demo"]);
    assert.equal(result.stderr, "stirctl: nothing to commit: write the tests first\n");
    assert.equal(branch(dir), "main");
    assert.equal(git(["branch", "--list", "stir/*"], dir), "");
  });

  describe("with start checks", () => {
    const LINT = {
      ...CONFIG,
      startChecks: [
        { name: "lint", run: "! grep -rl bad test || { echo 'lint: bad code'; exit 3; }" },
        { name: "never", run: "echo ran > ran.txt" },
      ],
    };

    test("runs them, then commits and records the baseline", async () => {
      const dir = project({ ...CONFIG, startChecks: [{ name: "lint", run: "echo linted > linted.txt" }] });
      write(dir, { "test/a.test": "a\n", "names.txt": "first\n" });
      const result = await stirctl(dir, ["start", "demo"]);
      assert.equal(result.code, 0, result.stdout);
      assert.equal(git(["show", "HEAD:linted.txt"], dir), "linted\n");
      assert.equal(readItem(dir)?.baseline, head(dir));
    });

    test("a failing check leaves the repository as it was, and start can run again", async () => {
      const dir = project(LINT);
      const base = head(dir);
      write(dir, { "test/a.test": "bad\n", "names.txt": "first\n" });
      const result = await stirctl(dir, ["start", "demo"]);
      assert.deepEqual(result, {
        code: 1,
        stdout:
          'FAILED\n\nThe check "lint" failed (`! grep -rl bad test || { echo \'lint: bad code\'; exit 3; }`, exit code 3):\n' +
          "test/a.test\nlint: bad code\n\nNothing was committed: fix it, then run `stirctl start demo` again.\n",
        stderr: "",
      });
      assert.equal(branch(dir), "main");
      assert.equal(head(dir), base);
      assert.equal(git(["branch", "--list", "stir/*"], dir), "");
      assert.equal(readItem(dir), null);
      assert.equal(exists(dir, "ran.txt"), false);

      write(dir, { "test/a.test": "good\n" });
      assert.equal((await stirctl(dir, ["start", "demo"])).code, 0);
      assert.equal(branch(dir), "stir/demo");
      assert.equal(readItem(dir)?.base, base);
    });

    test("again, a failing check keeps the commit and the baseline", async () => {
      const dir = await started(LINT);
      const before = readItem(dir);
      write(dir, { "test/a.test": "bad\n" });
      const result = await stirctl(dir, ["start", "demo"]);
      assert.equal(result.code, 1);
      assert.match(result.stdout, /^FAILED\n\nThe check "lint" failed/);
      assert.deepEqual(readItem(dir), before);
      assert.equal(head(dir), before?.baseline);
      assert.equal(git(["status", "--porcelain", "test"], dir), " M test/a.test\n");
    });
  });
});

describe("verify", () => {
  test("passes when the tests are intact and the checks pass", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    const result = await stirctl(dir, ["verify"]);
    assert.deepEqual(result, { code: 0, stdout: "OK\n", stderr: "" });
  });

  test("accepts the recorded baseline, abbreviated", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    assert.equal((await stirctl(dir, ["verify", "--baseline", head(dir).slice(0, 12)])).stdout, "OK\n");
  });

  test("reports a failing check with the end of its output", async () => {
    const dir = await started();
    const result = await stirctl(dir, ["verify"]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /^FAILED\n\nThe check "done" failed \(`.*`, exit code 1\):\nsrc\/done.txt is missing$/m);
  });

  test("keeps the last 80 lines of a check output", async () => {
    const dir = await started({ ...CONFIG, implementerChecks: [{ name: "long", run: "seq 100; exit 3" }] });
    const result = await stirctl(dir, ["verify"]);
    assert.match(result.stdout, /exit code 3\):\n\[20 lines cut\]\n21\n/);
    assert.match(result.stdout, /\n100\n$/);
  });

  test("stops at the first failing check", async () => {
    const dir = await started({
      ...CONFIG,
      implementerChecks: [
        { name: "first", run: "true" },
        { name: "second", run: "exit 1" },
        { name: "third", run: "exit 1" },
      ],
    });
    const result = await stirctl(dir, ["verify"]);
    assert.match(result.stdout, /"second"/);
    assert.doesNotMatch(result.stdout, /"third"/);
  });

  test("reports changed, deleted and new protected files, and skips the checks", async () => {
    const dir = await started();
    write(dir, { "test/names.txt": "", "test/a.test": "changed\n", "test/new.test": "new\n", "src/done.txt": "done\n" });
    git(["rm", "-q", "--cached", "test/a.test"], dir);
    const result = await stirctl(dir, ["verify"]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /Protected files changed since the baseline [0-9a-f]{12}:\nD\ttest\/a.test/);
    assert.match(result.stdout, /Restore them exactly as they were/);
    assert.match(result.stdout, /New files in protected paths, remove them:\ntest\/a.test\ntest\/names.txt\ntest\/new.test/);
    assert.match(result.stdout, /The checks did not run: restore the tests first\.$/m);
  });

  test("reports the tests of the baseline no longer listed", async () => {
    const dir = await started();
    write(dir, { "names.txt": "second\nnew\n", "src/done.txt": "done\n" });
    const result = await stirctl(dir, ["verify"]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /Tests of the baseline no longer found:\n- first\n\nThe checks did not run/);
  });

  test("reports a baseline that differs from the recorded one", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    const base = readItem(dir)!.base;
    const result = await stirctl(dir, ["verify", "--baseline", base]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, new RegExp(`The recorded baseline ${head(dir)} differs from ${base}: the state file was changed\\.`));
  });

  test("works with a baseline and no recorded item", async () => {
    const dir = project();
    write(dir, { "src/done.txt": "done\n" });
    assert.equal((await stirctl(dir, ["verify", "--baseline", head(dir)])).stdout, "OK\n");
  });

  test("needs a baseline", async () => {
    const result = await stirctl(project(), ["verify"]);
    assert.equal(result.stderr, "stirctl: no baseline: give --baseline <sha>\n");
  });

  test("refuses a baseline that is not a commit", async () => {
    const result = await stirctl(project(), ["verify", "--baseline", "0123456789abcdef"]);
    assert.equal(result.code, 2);
    assert.equal(result.stderr, "stirctl: baseline 0123456789abcdef is not a commit of this repository\n");
  });
});

describe("commit-round", () => {
  test("commits every change but stir.local.json", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n", ".claude/stir.local.json": "{}" });
    const result = await stirctl(dir, ["commit-round", "feat:", "round", "1"]);
    assert.equal(result.stdout, `${head(dir)}\n`);
    assert.equal(git(["log", "-1", "--format=%s"], dir).trim(), "feat: round 1");
    assert.equal(git(["status", "--porcelain"], dir).trim(), "?? .claude/stir.local.json");
  });

  test("says when there is nothing to commit", async () => {
    const dir = await started();
    const before = head(dir);
    assert.equal((await stirctl(dir, ["commit-round", "nothing"])).stdout, "nothing to commit\n");
    assert.equal(head(dir), before);
  });

  test("needs a message", async () => {
    const result = await stirctl(await started(), ["commit-round", " "]);
    assert.equal(result.stderr, "stirctl: commit-round needs a message\n");
  });
});

describe("finish", () => {
  test("squashes the item into one commit on the base and clears its state", async () => {
    const dir = await started();
    const { base } = readItem(dir)!;
    write(dir, { "src/done.txt": "done\n" });
    await stirctl(dir, ["commit-round", "round 1"]);
    write(dir, { ".git/stir/agents/agent-1/blocks": "2\n" });
    const result = await stirctl(dir, ["finish", "feat(demo):", "the demo"]);
    assert.equal(result.stdout, `${head(dir)} on stir/demo\n`);
    assert.equal(head(dir, "HEAD~1"), base);
    assert.equal(git(["log", "-1", "--format=%s"], dir).trim(), "feat(demo): the demo");
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir).trim(), "names.txt\nsrc/done.txt\ntest/a.test");
    assert.equal(readItem(dir), null);
    assert.equal(exists(dir, ".git/stir/agents"), false);
  });

  test("refuses a dirty working tree", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    const result = await stirctl(dir, ["finish", "feat: done"]);
    assert.equal(result.stderr, "stirctl: the working tree has changes: commit the round first\n");
    assert.notEqual(readItem(dir), null);
  });

  test("needs an item in progress", async () => {
    const result = await stirctl(project(), ["finish", "feat: done"]);
    assert.equal(result.stderr, "stirctl: no item in progress\n");
  });

  test("needs a message", async () => {
    const result = await stirctl(await started(), ["finish"]);
    assert.equal(result.stderr, "stirctl: finish needs the message of the commit\n");
  });
});

describe("status", () => {
  test("shows the item in progress", async () => {
    const dir = await started();
    const result = await stirctl(dir, ["status"]);
    assert.deepEqual(JSON.parse(result.stdout), readItem(dir));
  });

  test("says when no item is in progress", async () => {
    assert.equal((await stirctl(repo(), ["status"])).stdout, "no item in progress\n");
  });
});

test("runs from a subdirectory of the repository", async () => {
  const dir = await started();
  write(dir, { "src/done.txt": "done\n" });
  assert.equal((await stirctl(`${dir}/src`, ["verify"])).stdout, "OK\n");
});
