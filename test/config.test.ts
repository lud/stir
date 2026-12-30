import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { project, repo, stirctl, write } from "./helpers.ts";

const FULL = {
  protected: ["test/**", "fixtures/**"],
  listTests: "node --test --list",
  implementerChecks: [
    { name: "tests", run: "node --test" },
    { name: "types", run: "tsc --noEmit" },
  ],
  testWriterChecks: [{ name: "format", run: "prettier --check test" }],
  userChecks: [{ name: "tests", run: "node --test" }],
  minReviewRounds: 1,
  maxReviewRounds: 4,
  maxListReviewRounds: 2,
  testListDir: "docs/cases",
};

describe("config", () => {
  test("shows the whole configuration", async () => {
    const result = await stirctl(project(FULL), ["config"]);
    assert.equal(
      result.stdout,
      [
        "- Read from: `.claude/stir.json`",
        "- Protected paths (the tests): `test/**`, `fixtures/**`",
        "- Command listing the tests: `node --test --list`",
        "- Test writer checks, a FINISHED of the test writer and `stirctl baseline` must pass them, in order:",
        "  - format: `prettier --check test`",
        "- Implementer checks, a FINISHED of the implementer must pass them, in order:",
        "  - tests: `node --test`",
        "  - types: `tsc --noEmit`",
        "- User checks, run when Claude ends a turn and no batch is in progress, in order:",
        "  - tests: `node --test`",
        "- Review rounds: at least 1, at most 4",
        "- Test list review rounds: at most 2",
        "- Directory of the test lists and the specs stir writes: `docs/cases`",
        "",
      ].join("\n"),
    );
  });

  test("shows the defaults of a minimal configuration", async () => {
    const result = await stirctl(project({ protected: ["test/**"] }), ["config"]);
    assert.match(result.stdout, /- Command listing the tests: \(none\)\n/);
    assert.match(result.stdout, /- Test writer checks, a FINISHED of the test writer and `stirctl baseline` must pass them, in order:\n {2}\(none\)\n/);
    assert.match(result.stdout, /- Implementer checks, a FINISHED of the implementer must pass them, in order:\n {2}\(none\)\n/);
    assert.match(result.stdout, /- User checks, run when Claude ends a turn and no batch is in progress, in order:\n {2}\(none\)\n/);
    assert.match(result.stdout, /- Review rounds: at least 1, at most 5\n- Test list review rounds: at most 3\n- Directory of the test lists and the specs stir writes: `\.stir`\n$/);
  });

  test("says when the user checks are switched off", async () => {
    const dir = project(FULL);
    write(dir, { "docs/cases/state.json": JSON.stringify({ userChecks: "off" }) });
    assert.match(
      (await stirctl(dir, ["config"])).stdout,
      /\n- User checks, off: the user turned them off, `\/stir:user-check on` turns them on, in order:\n {2}- tests: `node --test`\n/,
    );
  });

  test("prefers stir.local.json", async () => {
    const dir = project(FULL);
    write(dir, { ".claude/stir.local.json": JSON.stringify({ protected: ["spec/**"] }) });
    const result = await stirctl(dir, ["config"]);
    assert.match(result.stdout, /^- Read from: `\.claude\/stir\.local\.json`\n- Protected paths \(the tests\): `spec\/\*\*`\n/);
  });

  test("shows one value", async () => {
    const dir = project(FULL);
    assert.equal((await stirctl(dir, ["config", "maxReviewRounds"])).stdout, "4\n");
    assert.equal((await stirctl(dir, ["config", "listTests"])).stdout, "node --test --list\n");
    assert.equal((await stirctl(dir, ["config", "protected"])).stdout, '["test/**","fixtures/**"]\n');
    assert.equal((await stirctl(dir, ["config", "testWriterChecks"])).stdout, '[{"name":"format","run":"prettier --check test"}]\n');
    assert.equal((await stirctl(dir, ["config", "userChecks"])).stdout, '[{"name":"tests","run":"node --test"}]\n');
    assert.equal((await stirctl(project({ protected: ["test/**"] }), ["config", "minReviewRounds"])).stdout, "1\n");
    assert.equal((await stirctl(project({ protected: ["test/**"] }), ["config", "testListDir"])).stdout, ".stir\n");
    assert.equal((await stirctl(dir, ["config", "testListDir"])).stdout, "docs/cases\n");
  });

  test("refuses an unknown key", async () => {
    const result = await stirctl(project(FULL), ["config", "nope"]);
    assert.deepEqual(result, { code: 2, stdout: "", stderr: "stirctl: unknown configuration key: nope\n" });
  });

  test("tells to run /stir:setup when stir is not set up", async () => {
    const dir = repo();
    assert.match((await stirctl(dir, ["config"])).stdout, /^stir is not set up in this project: .* run `\/stir:setup`, and stop\.\n$/);
    assert.equal((await stirctl(dir, ["config", "maxReviewRounds"])).stdout, "(not configured)\n");
  });

  const invalid: [string, object, RegExp][] = [
    ["no protected path", {}, /"protected" must list at least one glob/],
    ["the former \"checks\" key", { protected: ["t/**"], checks: [] }, /"checks" is now "implementerChecks": please rename it/],
    ["the former \"startChecks\" key", { protected: ["t/**"], startChecks: [] }, /"startChecks" is now "testWriterChecks": please rename it/],
    ["an empty protected list", { protected: [] }, /"protected" must list at least one glob/],
    ["user checks that are not a list", { protected: ["t/**"], userChecks: "npm test" }, /"userChecks" must be a list of checks/],
    ["a minimum of 0 review rounds", { protected: ["t/**"], minReviewRounds: 0 }, /"minReviewRounds" must be an integer of at least 1/],
    ["a fractional minimum", { protected: ["t/**"], minReviewRounds: 1.5 }, /"minReviewRounds" must be an integer/],
    ["a fractional maximum", { protected: ["t/**"], maxReviewRounds: 3.5 }, /"minReviewRounds" must be an integer/],
    ["a list review cap of 0", { protected: ["t/**"], maxListReviewRounds: 0 }, /"maxListReviewRounds" must be an integer of at least 1/],
    ["an empty test list directory", { protected: ["t/**"], testListDir: " " }, /"testListDir" must be a path/],
    ["a test list directory that is not a string", { protected: ["t/**"], testListDir: 3 }, /"testListDir" must be a path/],
    ["a maximum under the minimum", { protected: ["t/**"], minReviewRounds: 3, maxReviewRounds: 2 }, /"maxReviewRounds" one of at least "minReviewRounds"/],
  ];
  for (const [name, config, message] of invalid) {
    test(`refuses ${name}`, async () => {
      const result = await stirctl(project(config), ["config"]);
      assert.equal(result.code, 2);
      assert.match(result.stderr, /^stirctl: .*\.claude\/stir\.json: /);
      assert.match(result.stderr, message);
    });
  }
});
