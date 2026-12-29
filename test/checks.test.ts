import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { git } from "../src/git.ts";
import { readChecks } from "../src/state.ts";
import { CONFIG, handback, hook, lastDecision, project, started, stirctl, write } from "./helpers.ts";

const CHECKED = {
  ...CONFIG,
  testWriterChecks: [{ name: "lint", run: "echo linted" }],
  implementerChecks: [
    { name: "done", run: "test -f src/done.txt && echo done" },
    { name: "long", run: "seq 30" },
  ],
};

function reviewerStart(agent_type: string): object {
  return { hook_event_name: "SubagentStart", agent_type, agent_id: "agent-9" };
}

function context(output: Awaited<ReturnType<typeof hook>>): string {
  const specific = (output as { hookSpecificOutput?: { hookEventName: string; additionalContext: string } } | null)?.hookSpecificOutput;
  assert.equal(specific?.hookEventName, "SubagentStart");
  return specific!.additionalContext;
}

describe("saved check results", () => {
  test("baseline saves the test writer checks with their output", async () => {
    const dir = await started(CHECKED);
    assert.deepEqual(readChecks(dir, "test-writer")?.outputs, [{ name: "lint", run: "echo linted", output: "linted" }]);
    assert.equal(readChecks(dir, "implementer"), null);
  });

  test("verify saves the implementer checks when they pass, the output cut to its last 20 lines", async () => {
    const dir = await started(CHECKED);
    write(dir, { "src/done.txt": "done\n" });
    assert.equal((await stirctl(dir, ["verify"])).stdout, "OK\n");
    const outputs = readChecks(dir, "implementer")?.outputs;
    assert.deepEqual(outputs?.[0], { name: "done", run: "test -f src/done.txt && echo done", output: "done" });
    assert.match(outputs?.[1].output ?? "", /^\[10 lines cut\]\n11\n12\n/);
    assert.match(outputs?.[1].output ?? "", /\n30$/);
  });

  test("saves the stderr of every command of a check", async () => {
    const dir = await started({ ...CONFIG, testWriterChecks: [{ name: "chain", run: "echo early >&2 && echo late" }] });
    assert.equal(readChecks(dir, "test-writer")?.outputs[0].output, "early\nlate");
  });

  test("a failing verify saves nothing", async () => {
    const dir = await started(CHECKED);
    assert.equal((await stirctl(dir, ["verify"])).code, 1);
    assert.equal(readChecks(dir, "implementer"), null);
  });

  test("the gate saves the checks of a FINISHED it lets through", async () => {
    const dir = await started(CHECKED);
    write(dir, { "src/done.txt": "done\n" });
    assert.equal(await hook(dir, "gate", handback("FINISHED\n\nDone.")), null);
    assert.equal(readChecks(dir, "implementer")?.outputs.length, 2);
    assert.equal(await hook(dir, "gate", handback("FINISHED\n\nTests.", { agent_type: "stir:test-writer" })), null);
    assert.deepEqual(readChecks(dir, "test-writer")?.outputs.map((check) => check.name), ["lint"]);
  });

  test("saving leaves the index of the repository as it was", async () => {
    const dir = await started(CHECKED);
    write(dir, { "src/done.txt": "done\n", "src/staged.txt": "staged\n" });
    git(["add", "src/staged.txt"], dir);
    const before = git(["status", "--porcelain"], dir);
    await stirctl(dir, ["verify"]);
    assert.equal(git(["status", "--porcelain"], dir), before);
  });

  test("finish clears them", async () => {
    const dir = await started(CHECKED);
    write(dir, { "src/done.txt": "done\n" });
    await stirctl(dir, ["verify"]);
    await stirctl(dir, ["commit-round", "round"]);
    await stirctl(dir, ["finish", "feat: done"]);
    assert.equal(readChecks(dir, "implementer"), null);
    assert.equal(readChecks(dir, "test-writer"), null);
  });
});

test("a gitignored stir.local.json works with baseline, verify and commit-round", async () => {
  const dir = project();
  write(dir, { ".gitignore": ".claude/stir.local.json\n", ".claude/stir.local.json": JSON.stringify(CHECKED), "test/a.test": "a\n" });
  assert.equal((await stirctl(dir, ["baseline", "demo"])).code, 0);
  write(dir, { "src/done.txt": "done\n" });
  assert.equal((await stirctl(dir, ["verify"])).stdout, "OK\n");
  assert.match((await stirctl(dir, ["commit-round", "round"])).stdout, /^[0-9a-f]{40}\n$/);
  assert.match(context(await hook(dir, "review-context", reviewerStart("stir:impl-code-reviewer"))), /Do not run them again/);
});

describe("review-context", () => {
  async function verified(): Promise<string> {
    const dir = await started(CHECKED);
    write(dir, { "src/done.txt": "done\n" });
    await stirctl(dir, ["verify"]);
    await stirctl(dir, ["commit-round", "round"]);
    return dir;
  }

  test("gives the impl code reviewer the implementer checks that passed on its code", async () => {
    const dir = await verified();
    const text = context(await hook(dir, "review-context", reviewerStart("stir:impl-code-reviewer")));
    assert.match(text, /^## The checks of the project\n\nThese checks gate the implementation, and they passed on the code you review\. Do not run them again/);
    assert.match(text, /as configured in the project, and the end of its output: a line `\[N lines cut\]` at the top/);
    assert.match(text, /### done\n\nCommand: `test -f src\/done\.txt && echo done`\n\n```\ndone\n```/);
    assert.match(text, /### long\n\nCommand: `seq 30`\n\n```\n\[10 lines cut\]\n11\n/);
    assert.equal(lastDecision(dir), "injected");
  });

  test("gives the test code reviewer the test writer checks, which do not run the tests", async () => {
    const dir = await started(CHECKED);
    const text = context(await hook(dir, "review-context", reviewerStart("stir:test-code-reviewer")));
    assert.match(text, /They do not run the tests: the tests are red by design/);
    assert.match(text, /### lint\n\nCommand: `echo linted`\n\n```\nlinted\n```/);
  });

  test("says when the code changed since the checks passed", async () => {
    const dir = await verified();
    write(dir, { "src/later.txt": "later\n" });
    const text = context(await hook(dir, "review-context", reviewerStart("stir:impl-code-reviewer")));
    assert.match(text, /passed on an earlier state of the code: the code changed since\./);
    assert.doesNotMatch(text, /Do not run them again/);
    assert.equal(lastDecision(dir), "injected: stale");
  });

  test("ignores a change to stir.local.json", async () => {
    const dir = await verified();
    write(dir, { ".claude/stir.local.json": JSON.stringify(CHECKED) });
    assert.match(context(await hook(dir, "review-context", reviewerStart("stir:impl-code-reviewer"))), /Do not run them again/);
  });

  test("gives nothing without saved results, or with no check configured", async () => {
    const dir = await started(CONFIG);
    assert.equal(await hook(dir, "review-context", reviewerStart("stir:impl-code-reviewer")), null);
    assert.equal(lastDecision(dir), "skipped: no check results");
    assert.equal(await hook(dir, "review-context", reviewerStart("stir:test-code-reviewer")), null);
  });

  test("gives nothing to other agents", async () => {
    const dir = await verified();
    for (const type of ["stir:implementer", "stir:test-list-reviewer", "impl-code-reviewer", "test-code-reviewer", "general-purpose", ""]) {
      assert.equal(await hook(dir, "review-context", reviewerStart(type)), null, type);
    }
  });

  test("gives nothing outside a git repository", async () => {
    const dir = project();
    const result = await stirctl(dir, ["review-context"], JSON.stringify({ ...reviewerStart("stir:impl-code-reviewer"), cwd: "/" }));
    assert.equal(result.stdout, "");
  });
});
