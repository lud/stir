import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { git } from "../src/git.ts";
import { readBatch } from "../src/state.ts";
import { branch, CONFIG, exists, head, project, repo, started, stirctl, tempDir, write } from "./helpers.ts";

describe("baseline", () => {
  test("commits the tests on the branch it names and records the baseline", async () => {
    const dir = project();
    const base = head(dir);
    write(dir, { "test/a.test": "a\n", "names.txt": "first\nsecond\nfirst\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(branch(dir), "stir/demo");
    assert.equal(git(["log", "-1", "--format=%s"], dir).trim(), "test(demo): add the tests");
    assert.deepEqual(readBatch(dir), { batch: "demo", branch: "stir/demo", base, baseline: head(dir), tests: ["first", "second"], protect: [] });
    assert.match(result.stdout, /tests listed: 2\n/);
    assert.match(result.stdout, new RegExp(`stirctl verify --baseline ${head(dir)}`));
    assert.match(result.stdout, new RegExp(`${base.slice(0, 12)}\\.\\.HEAD`));
  });

  test("lists the tests from the stdout of listTests only", async () => {
    const dir = project({ ...CONFIG, listTests: "cat names.txt; ls missing.txt" });
    write(dir, { "test/a.test": "a\n", "names.txt": "first\n" });
    await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
    assert.deepEqual(readBatch(dir)?.tests, ["first"]);
  });

  test("says the test list is not available without listTests", async () => {
    const dir = project({ protected: ["test/**"] });
    write(dir, { "test/a.test": "a\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
    assert.match(result.stdout, /tests listed: not available/);
    assert.deepEqual(readBatch(dir)?.tests, []);
  });

  test("leaves stir.local.json out of the commit", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n", ".claude/stir.local.json": JSON.stringify(CONFIG) });
    await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
    assert.equal(git(["status", "--porcelain"], dir).trim(), "?? .claude/stir.local.json");
  });

  test("again, commits the changed tests only and moves the baseline", async () => {
    const dir = await started();
    const before = readBatch(dir)!;
    write(dir, { "test/b.test": "b\n", "src/code.txt": "code\n", "names.txt": "first\nsecond\nthird\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(git(["log", "-1", "--format=%s"], dir).trim(), "test(demo): update the tests");
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir).trim(), "test/b.test");
    assert.deepEqual(readBatch(dir), { ...before, baseline: head(dir), tests: ["first", "second", "third"] });
  });

  test("again with no change to the tests, keeps the baseline", async () => {
    const dir = await started();
    const before = readBatch(dir);
    write(dir, { "src/code.txt": "code\n" });
    assert.equal((await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"])).code, 0);
    assert.deepEqual(readBatch(dir), before);
  });

  for (const name of ["", "Demo", "de_mo", "de mo"]) {
    test(`refuses the item name ${JSON.stringify(name)}`, async () => {
      const result = await stirctl(project(), name === "" ? ["baseline"] : ["baseline", name]);
      assert.equal(result.code, 2);
      assert.match(result.stderr, /baseline needs a batch name in kebab-case/);
    });
  }

  test("refuses another item while one is in progress", async () => {
    const result = await stirctl(await started(), ["baseline", "other"]);
    assert.equal(result.code, 2);
    assert.equal(result.stderr, 'stirctl: batch "demo" is in progress: finish it first\n');
  });

  test("refuses a repository with no commit", async () => {
    const dir = tempDir();
    git(["init", "-q", "-b", "main"], dir);
    write(dir, { ".claude/stir.json": JSON.stringify(CONFIG) });
    const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
    assert.equal(result.stderr, "stirctl: the repository has no commit yet\n");
  });

  test("refuses to resume from another branch", async () => {
    const dir = await started();
    git(["switch", "-q", "main"], dir);
    for (const argv of [["baseline", "demo"], ["baseline", "demo", "--branch", "stir/demo"]]) {
      const result = await stirctl(dir, argv);
      assert.equal(result.stderr, 'stirctl: batch "demo" is in progress on stir/demo: switch back to it first\n');
    }
  });

  test("refuses to start with nothing to commit, before creating the branch", async () => {
    const dir = project();
    write(dir, { ".claude/stir.local.json": JSON.stringify(CONFIG) });
    const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
    assert.equal(result.stderr, "stirctl: nothing to commit: write the tests first\n");
    assert.equal(branch(dir), "main");
    assert.equal(git(["branch", "--list", "stir/*"], dir), "");
  });

  describe("with test writer checks", () => {
    const LINT = {
      ...CONFIG,
      testWriterChecks: [
        { name: "lint", run: "! grep -rl bad test || { echo 'lint: bad code'; exit 3; }" },
        { name: "never", run: "echo ran > ran.txt" },
      ],
    };

    test("runs them, then commits and records the baseline", async () => {
      const dir = project({ ...CONFIG, testWriterChecks: [{ name: "lint", run: "echo linted > linted.txt" }] });
      write(dir, { "test/a.test": "a\n", "names.txt": "first\n" });
      const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
      assert.equal(result.code, 0, result.stdout);
      assert.equal(git(["show", "HEAD:linted.txt"], dir), "linted\n");
      assert.equal(readBatch(dir)?.baseline, head(dir));
    });

    test("a failing check leaves the repository as it was, and baseline can run again", async () => {
      const dir = project(LINT);
      const base = head(dir);
      write(dir, { "test/a.test": "bad\n", "names.txt": "first\n" });
      const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
      assert.deepEqual(result, {
        code: 1,
        stdout:
          'FAILED\n\nThe check "lint" failed (`! grep -rl bad test || { echo \'lint: bad code\'; exit 3; }`, exit code 3):\n' +
          "test/a.test\nlint: bad code\n\nNothing was committed: fix it, then run `stirctl baseline demo` again.\n",
        stderr: "",
      });
      assert.equal(branch(dir), "main");
      assert.equal(head(dir), base);
      assert.equal(git(["branch", "--list", "stir/*"], dir), "");
      assert.equal(readBatch(dir), null);
      assert.equal(exists(dir, "ran.txt"), false);

      write(dir, { "test/a.test": "good\n" });
      assert.equal((await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"])).code, 0);
      assert.equal(branch(dir), "stir/demo");
      assert.equal(readBatch(dir)?.base, base);
    });

    test("again, a failing check keeps the commit and the baseline", async () => {
      const dir = await started(LINT);
      const before = readBatch(dir);
      write(dir, { "test/a.test": "bad\n" });
      const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/demo"]);
      assert.equal(result.code, 1);
      assert.match(result.stdout, /^FAILED\n\nThe check "lint" failed/);
      assert.deepEqual(readBatch(dir), before);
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
    const base = readBatch(dir)!.base;
    const result = await stirctl(dir, ["verify", "--baseline", base]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, new RegExp(`The recorded baseline ${head(dir)} differs from ${base}: the state file was changed\\.`));
  });

  test("works with a baseline and no recorded batch", async () => {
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
  test("squashes the batch into one commit on the base and clears its state", async () => {
    const dir = await started();
    const { base } = readBatch(dir)!;
    write(dir, { "src/done.txt": "done\n" });
    await stirctl(dir, ["commit-round", "round 1"]);
    write(dir, { ".git/stir/agents/agent-1/blocks": "2\n" });
    const result = await stirctl(dir, ["finish", "feat(demo):", "the demo"]);
    assert.equal(result.stdout, `${head(dir)} on stir/demo\n`);
    assert.equal(head(dir, "HEAD~1"), base);
    assert.equal(git(["log", "-1", "--format=%s"], dir).trim(), "feat(demo): the demo");
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir).trim(), "names.txt\nsrc/done.txt\ntest/a.test");
    assert.equal(readBatch(dir), null);
    assert.equal(exists(dir, ".git/stir/agents"), false);
  });

  test("refuses a dirty working tree", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    const result = await stirctl(dir, ["finish", "feat: done"]);
    assert.equal(result.stderr, "stirctl: the working tree has changes: commit the round first\n");
    assert.notEqual(readBatch(dir), null);
  });

  test("needs an item in progress", async () => {
    const result = await stirctl(project(), ["finish", "feat: done"]);
    assert.equal(result.stderr, "stirctl: no batch in progress\n");
  });

  test("needs a message", async () => {
    const result = await stirctl(await started(), ["finish"]);
    assert.equal(result.stderr, "stirctl: finish needs the message of the commit\n");
  });
});

describe("status", () => {
  test("shows the batch in progress", async () => {
    const dir = await started();
    const result = await stirctl(dir, ["status"]);
    assert.deepEqual(JSON.parse(result.stdout), readBatch(dir));
  });

  test("says when no batch is in progress", async () => {
    assert.equal((await stirctl(repo(), ["status"])).stdout, "no batch in progress\n");
  });
});

test("runs from a subdirectory of the repository", async () => {
  const dir = await started();
  write(dir, { "src/done.txt": "done\n" });
  assert.equal((await stirctl(`${dir}/src`, ["verify"])).stdout, "OK\n");
});

describe("batches", () => {
  test("baseline works on the current branch without --branch", async () => {
    const dir = project();
    const base = head(dir);
    write(dir, { "test/a.test": "a\n", "names.txt": "first\n" });
    const result = await stirctl(dir, ["baseline", "demo"]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(branch(dir), "main");
    assert.equal(head(dir, "HEAD~1"), base);
    assert.equal(readBatch(dir)?.branch, "main");
  });

  test("baseline refuses a branch that exists, before committing", async () => {
    const dir = project();
    git(["branch", "stir/feature"], dir);
    const base = head(dir);
    write(dir, { "test/a.test": "a\n", "names.txt": "first\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--branch", "stir/feature"]);
    assert.equal(result.code, 2);
    assert.equal(result.stderr, "stirctl: --branch: stir/feature exists already: name a new branch, or switch to it to work on it\n");
    assert.equal(branch(dir), "main");
    assert.equal(head(dir), base);
    assert.equal(readBatch(dir), null);
  });

  test("baseline takes --branch naming the current branch", async () => {
    const dir = project();
    git(["switch", "-q", "-c", "stir/feature"], dir);
    write(dir, { "test/a.test": "a\n", "names.txt": "first\n" });
    assert.equal((await stirctl(dir, ["baseline", "demo", "--branch", "stir/feature"])).code, 0);
    assert.equal(branch(dir), "stir/feature");
    assert.equal(readBatch(dir)?.branch, "stir/feature");
  });

  test("baseline takes any branch name git takes", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n" });
    assert.equal((await stirctl(dir, ["baseline", "demo", "--branch", "lud/004.spec.Foo/ENG-12_bar"])).code, 0);
    assert.equal(branch(dir), "lud/004.spec.Foo/ENG-12_bar");
  });

  test("baseline refuses a branch name git refuses, before committing", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--branch", "a..b"]);
    assert.equal(result.stderr, "stirctl: --branch: a..b is not a valid branch name for git\n");
    assert.equal(branch(dir), "main");
    assert.equal(git(["status", "--porcelain", "--untracked-files=all"], dir).trim(), "?? test/a.test");
  });

  test("baseline refuses a detached HEAD without --branch", async () => {
    const dir = project();
    git(["switch", "-q", "--detach"], dir);
    write(dir, { "test/a.test": "a\n" });
    const result = await stirctl(dir, ["baseline", "demo"]);
    assert.equal(result.stderr, "stirctl: HEAD is detached: switch to a branch, or give --branch <name>\n");
  });

  test("baseline refuses another branch than the one of the batch in progress", async () => {
    const result = await stirctl(await started(), ["baseline", "demo", "--branch", "other"]);
    assert.equal(result.stderr, 'stirctl: batch "demo" is in progress on stir/demo: switch back to it first\n');
  });

  test("the next batch starts from the commit of the previous one, on the same branch", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    await stirctl(dir, ["commit-round", "round 1"]);
    await stirctl(dir, ["finish", "feat: first batch"]);
    const first = head(dir);
    write(dir, { "test/b.test": "b\n", "names.txt": "first\nsecond\nthird\n" });
    const result = await stirctl(dir, ["baseline", "second"]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(branch(dir), "stir/demo");
    assert.deepEqual(readBatch(dir), {
      batch: "second",
      branch: "stir/demo",
      base: first,
      baseline: head(dir),
      tests: ["first", "second", "third"],
      protect: [],
    });
    write(dir, { "src/second.txt": "second\n" });
    await stirctl(dir, ["commit-round", "round 1"]);
    await stirctl(dir, ["finish", "feat: second batch"]);
    assert.equal(git(["log", "--format=%s", "main..HEAD"], dir), "feat: second batch\nfeat: first batch\n");
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir).trim(), "names.txt\nsrc/second.txt\ntest/b.test");
  });

  test("the output names the ranges of the reviewers", async () => {
    const dir = project();
    const base = head(dir).slice(0, 12);
    write(dir, { "test/a.test": "a\n" });
    const result = await stirctl(dir, ["baseline", "demo"]);
    assert.match(result.stdout, new RegExp(`tests of the batch: \`${base}\\.\\.${head(dir).slice(0, 12)}\``));
    assert.match(result.stdout, new RegExp(`whole batch, tests included: \`${base}\\.\\.HEAD\``));
  });
});

describe("--protect", () => {
  async function protectedProject(): Promise<string> {
    const dir = project();
    write(dir, { "test/a.test": "a\n", "names.txt": "first\n", "docs/list.md": "- a\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--protect", "docs/list.md"]);
    if (result.code !== 0) throw new Error(result.stderr);
    return dir;
  }

  test("records the path and lists it", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n", "docs/list.md": "- a\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--protect", "docs/list.md"]);
    assert.match(result.stdout, /\nprotected besides the tests: docs\/list\.md\n/);
    assert.deepEqual(readBatch(dir)?.protect, ["docs/list.md"]);
  });

  test("again, commits the path with the tests, and nothing else", async () => {
    const dir = await protectedProject();
    write(dir, { "docs/list.md": "- a\n- b\n", "test/a.test": "a2\n", "src/code.txt": "code\n" });
    assert.equal((await stirctl(dir, ["baseline", "demo"])).code, 0);
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir).trim(), "docs/list.md\ntest/a.test");
    assert.deepEqual(readBatch(dir)?.protect, ["docs/list.md"]);
  });

  test("paths add up across the baselines of a batch", async () => {
    const dir = await protectedProject();
    write(dir, { "docs/other.md": "o\n" });
    assert.equal((await stirctl(dir, ["baseline", "demo", "--protect", "docs/other.md", "--protect", "docs/list.md"])).code, 0);
    assert.deepEqual(readBatch(dir)?.protect, ["docs/list.md", "docs/other.md"]);
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir).trim(), "docs/other.md");
  });

  test("resolves a path from the working directory", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n", "docs/list.md": "- a\n" });
    assert.equal((await stirctl(`${dir}/docs`, ["baseline", "demo", "--protect", "list.md"])).code, 0);
    assert.deepEqual(readBatch(dir)?.protect, ["docs/list.md"]);
  });

  test("ignores a path outside the repository, and says so", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--protect", "/elsewhere/list.md", "--protect", "../list.md", "--protect", "."]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /\nprotected besides the tests: \(none\)\nignored, outside the repository: \/elsewhere\/list\.md, \.\.\/list\.md, \.\n/);
    assert.deepEqual(readBatch(dir)?.protect, []);
  });

  test("ignores a path git ignores, and says so", async () => {
    const dir = project();
    write(dir, { ".gitignore": ".stir/\n", ".stir/demo.test.md": "- a\n", "test/a.test": "a\n" });
    const result = await stirctl(dir, ["baseline", "demo", "--protect", ".stir/demo.test.md"]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /\nprotected besides the tests: \(none\)\nignored, git ignores them: \.stir\/demo\.test\.md\n/);
    assert.deepEqual(readBatch(dir)?.protect, []);
    assert.equal((await stirctl(dir, ["baseline", "demo", "--protect", ".stir/demo.test.md"])).code, 0);
  });

  test("verify reports a change to the path", async () => {
    const dir = await protectedProject();
    write(dir, { "docs/list.md": "- changed\n", "src/done.txt": "done\n" });
    const result = await stirctl(dir, ["verify"]);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /Protected files changed since the baseline [0-9a-f]{12}:\nM\tdocs\/list\.md/);
  });

  test("the next batch starts with no path", async () => {
    const dir = await protectedProject();
    write(dir, { "src/done.txt": "done\n" });
    await stirctl(dir, ["commit-round", "round"]);
    await stirctl(dir, ["finish", "feat: done"]);
    write(dir, { "test/b.test": "b\n" });
    await stirctl(dir, ["baseline", "second"]);
    assert.deepEqual(readBatch(dir)?.protect, []);
  });
});
