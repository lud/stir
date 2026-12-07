import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { readCounter, writeCounter } from "../src/state.ts";
import { CONFIG, handback, hook, lastDecision, project, started, stirctl, write } from "./helpers.ts";

const FINISHED = "FINISHED\n\nDone.";
const BLOCKED = "BLOCKED\n\nThe test first is wrong.";

function denial(output: Awaited<ReturnType<typeof hook>>): string {
  assert.equal(output?.hookSpecificOutput?.hookEventName, "PreToolUse");
  assert.equal(output?.hookSpecificOutput?.permissionDecision, "deny");
  return output!.hookSpecificOutput!.permissionDecisionReason;
}

describe("gate", () => {
  test("ignores the handback of another agent", async () => {
    const dir = await started();
    assert.equal(await hook(dir, "gate", handback("nothing", { agent_type: "stir:impl-code-reviewer" })), null);
    assert.equal(lastDecision(dir), "ignored: not the implementer nor the test writer");
  });

  test("ignores another tool, and an empty input", async () => {
    const dir = await started();
    assert.equal(await hook(dir, "gate", handback(FINISHED, { tool_name: "Bash" })), null);
    const result = await stirctl(dir, ["gate"]);
    assert.deepEqual(result, { code: 0, stdout: "", stderr: "" });
    assert.equal(lastDecision(dir), "ignored: not the implementer nor the test writer");
  });

  test("accepts the implementer agent type without the plugin prefix", async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    assert.equal(await hook(dir, "gate", handback(FINISHED, { agent_type: "implementer" })), null);
    assert.equal(lastDecision(dir), "allowed: checks passed");
  });

  test("refuses a report without a marker, with the contract", async () => {
    const dir = await started();
    for (const input of [handback("All done.\nFINISHED"), handback("", { tool_input: {} })]) {
      const reason = denial(await hook(dir, "gate", input));
      assert.match(reason, /^stir refused your report: its first line is not a marker\.\n\nThe report starts with a marker line/);
      assert.equal(lastDecision(dir), "denied: no marker");
    }
  });

  describe("FINISHED", () => {
    test("lets the report through when the checks pass, and resets the refusals", async () => {
      const dir = await started();
      writeCounter(dir, "agent-1", "blocks", 5);
      write(dir, { "src/done.txt": "done\n" });
      assert.equal(await hook(dir, "gate", handback("FINISHED  \n\nDone.")), null);
      assert.equal(lastDecision(dir), "allowed: checks passed");
      assert.equal(readCounter(dir, "agent-1", "blocks"), 0);
    });

    test("refuses the report when the checks fail, counting the refusals per agent", async () => {
      const dir = await started();
      let reason = denial(await hook(dir, "gate", handback(FINISHED)));
      assert.match(reason, /^stir refused your FINISHED report \(refusal 1 of 20\): the checks failed\.\n\nThe check "done" failed/);
      assert.match(reason, /src\/done.txt is missing\n\nFix the production code, then hand back FINISHED again\./);
      assert.match(reason, /hand back a report starting with BLOCKED instead\.\n\nThe report starts with a marker line/);
      reason = denial(await hook(dir, "gate", handback(FINISHED)));
      assert.match(reason, /\(refusal 2 of 20\)/);
      assert.equal(lastDecision(dir), "denied: checks failed (2/20)");
      assert.match(denial(await hook(dir, "gate", handback(FINISHED, { agent_id: "agent-2" }))), /\(refusal 1 of 20\)/);
    });

    test("refuses the report when the tests changed", async () => {
      const dir = await started();
      write(dir, { "src/done.txt": "done\n", "test/a.test": "changed\n" });
      const reason = denial(await hook(dir, "gate", handback(FINISHED)));
      assert.match(reason, /Protected files changed since the baseline/);
      assert.match(reason, /The checks did not run: restore the tests first\./);
    });

    test("lets the report through after 20 refusals, with a warning", async () => {
      const dir = await started();
      writeCounter(dir, "agent-1", "blocks", 20);
      const output = await hook(dir, "gate", handback(FINISHED));
      assert.deepEqual(output, {
        systemMessage: "stir: a FINISHED report was let through after 20 refusals; the checks still fail.",
      });
      assert.equal(lastDecision(dir), "allowed: refusal limit reached");
    });

    test("refuses the report when no baseline is recorded", async () => {
      const dir = project();
      const reason = denial(await hook(dir, "gate", handback(FINISHED)));
      assert.match(reason, /^stir refused your FINISHED report: no baseline is recorded for this work/);
      assert.equal(lastDecision(dir), "denied: no baseline");
    });

    test("refuses the report when the checks cannot run", async () => {
      const dir = await started();
      rmSync(join(dir, ".claude", "stir.json"));
      const reason = denial(await hook(dir, "gate", handback(FINISHED)));
      assert.match(reason, /^stir could not check your FINISHED report: no configuration: .*stir\.json is missing/);
      assert.match(reason, /hand back a report starting with BLOCKED that quotes this error\.$/);
      assert.equal(lastDecision(dir), "denied: error");
    });

    test("reads the repository from the cwd of the hook input", async () => {
      const dir = await started();
      write(dir, { "src/done.txt": "done\n" });
      const elsewhere = project();
      const result = await stirctl(elsewhere, ["gate"], JSON.stringify({ ...handback(FINISHED), cwd: dir }));
      assert.equal(result.stdout, "");
      assert.equal(lastDecision(dir), "allowed: checks passed");
    });

    test("reads the repository from the working directory without a cwd in the input", async () => {
      const dir = await started();
      write(dir, { "src/done.txt": "done\n" });
      const result = await stirctl(dir, ["gate"], JSON.stringify(handback(FINISHED)));
      assert.equal(result.stdout, "");
      assert.equal(lastDecision(dir), "allowed: checks passed");
    });
  });

  describe("BLOCKED", () => {
    test("lets the report through when the tests are intact, whatever the checks", async () => {
      const dir = await started();
      writeCounter(dir, "agent-1", "stops", 2);
      assert.equal(await hook(dir, "gate", handback(BLOCKED)), null);
      assert.equal(readCounter(dir, "agent-1", "stops"), 0);
      assert.equal(lastDecision(dir), "allowed: BLOCKED");
    });

    test("lets the report through when no baseline is recorded", async () => {
      const dir = project();
      writeCounter(dir, "agent-1", "stops", 2);
      assert.equal(await hook(dir, "gate", handback(BLOCKED)), null);
      assert.equal(readCounter(dir, "agent-1", "stops"), 0);
      assert.equal(lastDecision(dir), "allowed: BLOCKED, no baseline");
    });

    test("lets the report through when the tests cannot be checked", async () => {
      const dir = await started();
      rmSync(join(dir, ".claude", "stir.json"));
      assert.equal(await hook(dir, "gate", handback(BLOCKED)), null);
      assert.equal(lastDecision(dir), "allowed: BLOCKED, check error");
    });

    test("refuses the report 3 times when the tests changed, then lets it through with a warning", async () => {
      const dir = await started();
      write(dir, { "test/a.test": "changed\n", "names.txt": "second\n" });
      for (const refusal of [1, 2, 3]) {
        const reason = denial(await hook(dir, "gate", handback(BLOCKED)));
        assert.match(reason, new RegExp(`^stir refused your BLOCKED report \\(refusal ${refusal} of 3\\): the tests must be as the baseline left them`));
        assert.match(reason, /Protected files changed since the baseline/);
        assert.match(reason, /Tests of the baseline no longer found:\n- first/);
        assert.match(reason, /Restore them, then hand back again\./);
      }
      assert.equal(lastDecision(dir), "denied: BLOCKED with the tests changed (3/3)");
      const output = await hook(dir, "gate", handback(BLOCKED));
      assert.match(output?.systemMessage ?? "", /^stir: a BLOCKED report was let through with the protected paths changed/);
      assert.equal(output?.hookSpecificOutput, undefined);
      assert.equal(lastDecision(dir), "allowed: BLOCKED with the tests changed, refusal limit reached");
    });
  });
});

describe("gate for the test writer", () => {
  const writer = (message: string, input: object = {}) => handback(message, { agent_type: "stir:test-writer", ...input });
  const LINTED = { ...CONFIG, testWriterChecks: [{ name: "lint", run: "! grep -rl bad test || { echo 'lint: bad code'; exit 3; }" }] };

  test("lets a FINISHED through when the test writer checks pass, with no batch in progress", async () => {
    const dir = project(LINTED);
    write(dir, { "test/a.test": "good\n" });
    assert.equal(await hook(dir, "gate", writer(FINISHED)), null);
    assert.equal(lastDecision(dir), "allowed: checks passed");
  });

  test("accepts the agent type without the plugin prefix", async () => {
    const dir = project(LINTED);
    assert.equal(await hook(dir, "gate", writer(FINISHED, { agent_type: "test-writer" })), null);
    assert.equal(lastDecision(dir), "allowed: checks passed");
  });

  test("refuses a FINISHED when a test writer check fails, with its contract", async () => {
    const dir = project(LINTED);
    write(dir, { "test/a.test": "bad\n" });
    const reason = denial(await hook(dir, "gate", writer(FINISHED)));
    assert.match(reason, /^stir refused your FINISHED report \(refusal 1 of 20\): the checks failed\.\n\nThe check "lint" failed/);
    assert.match(reason, /lint: bad code\n\nFix the tests or the stubs, then hand back FINISHED again\./);
    assert.match(reason, /<the lines of the batch that block you>/);
    assert.doesNotMatch(reason, /\.git|stirctl/);
  });

  test("a handback let through resets the counters of the agent, for a resumed agent", async () => {
    const dir = project(LINTED);
    for (const counter of ["blocks", "blocked-refusals", "stops"]) writeCounter(dir, "agent-1", counter, 3);
    assert.equal(await hook(dir, "gate", writer(FINISHED)), null);
    for (const counter of ["blocks", "blocked-refusals", "stops"]) assert.equal(readCounter(dir, "agent-1", counter), 0, counter);
    writeCounter(dir, "agent-1", "stops", 3);
    assert.equal(await hook(dir, "gate", writer(BLOCKED)), null);
    assert.equal(readCounter(dir, "agent-1", "stops"), 0);
  });

  test("lets a BLOCKED through, whatever the checks and the tests", async () => {
    const dir = await started(LINTED);
    write(dir, { "test/a.test": "bad\n" });
    assert.equal(await hook(dir, "gate", writer(BLOCKED)), null);
    assert.equal(lastDecision(dir), "allowed: BLOCKED");
  });

  test("refuses a report without a marker, with its contract", async () => {
    const reason = denial(await hook(project(), "gate", writer("Done.")));
    assert.match(reason, /^stir refused your report: its first line is not a marker\.\n\n/);
    assert.match(reason, /<the test files written, the stubs added/);
  });

  test("refuses a FINISHED when the checks cannot run", async () => {
    const dir = project();
    rmSync(join(dir, ".claude", "stir.json"));
    const reason = denial(await hook(dir, "gate", writer(FINISHED)));
    assert.match(reason, /^stir could not check your FINISHED report: no configuration/);
  });
});
