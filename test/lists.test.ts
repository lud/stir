import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { git } from "../src/git.ts";
import { CONFIG, exists, project, read, repo, stirctl, tempDir, write } from "./helpers.ts";

describe("the .gitignore of the directory of the test lists", () => {
  for (const command of [["config"], ["config", "testListDir"], ["status"], ["user-check"], ["verify"], ["commit-round", "wip"], ["finish", "done"], ["baseline", "demo"]]) {
    test(`is written by stirctl ${command.join(" ")}`, async () => {
      const dir = project();
      await stirctl(dir, command);
      assert.equal(read(dir, ".stir/.gitignore"), "*\n");
      assert.equal(git(["status", "--porcelain"], dir), "");
    });
  }

  test("keeps the lists out of the baseline commit", async () => {
    const dir = project();
    write(dir, { ".stir/demo.test.md": "- a\n", "test/a.test": "a\n", "names.txt": "first\n" });
    assert.equal((await stirctl(dir, ["baseline", "demo"])).code, 0);
    assert.equal(git(["show", "--name-only", "--format=", "HEAD"], dir), "names.txt\ntest/a.test\n");
  });

  test("goes to the configured directory", async () => {
    const dir = project({ ...CONFIG, testListDir: "docs/cases" });
    await stirctl(dir, ["config"]);
    assert.equal(read(dir, "docs/cases/.gitignore"), "*\n");
    assert.equal(exists(dir, ".stir"), false);
  });

  test("is left as it is when it exists", async () => {
    const dir = project();
    write(dir, { ".stir/.gitignore": "*.log\n" });
    await stirctl(dir, ["config"]);
    assert.equal(read(dir, ".stir/.gitignore"), "*.log\n");
  });

  test("is not written at the root of the repository", async () => {
    const dir = project({ ...CONFIG, testListDir: "." });
    await stirctl(dir, ["config"]);
    assert.equal(exists(dir, ".gitignore"), false);
  });

  test("is not written outside the repository", async () => {
    const lists = tempDir();
    await stirctl(project({ ...CONFIG, testListDir: lists }), ["config"]);
    assert.equal(exists(lists, ".gitignore"), false);
  });

  test("is not written where git tracks files", async () => {
    const dir = repo({ "docs/guide.md": "guide\n", ".claude/stir.json": JSON.stringify({ ...CONFIG, testListDir: "docs" }) });
    await stirctl(dir, ["config"]);
    assert.equal(exists(dir, "docs/.gitignore"), false);
  });

  test("is not written where stir is not set up, nor on an invalid configuration", async () => {
    const dir = repo();
    await stirctl(dir, ["config"]);
    assert.equal(exists(dir, ".stir"), false);
    write(dir, { ".claude/stir.json": "{}" });
    assert.match((await stirctl(dir, ["config"])).stderr, /"protected" must list at least one glob/);
    assert.equal(exists(dir, ".stir"), false);
  });
});
