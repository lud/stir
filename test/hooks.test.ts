import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { hook, hookLog, lastDecision, project, repo, stirctl, tempDir } from "./helpers.ts";

function bash(command: string, agent_type = "stir:implementer"): object {
  return { hook_event_name: "PreToolUse", tool_name: "Bash", agent_type, agent_id: "agent-1", tool_input: { command } };
}

describe("guard", () => {
  const writes = [
    "git commit -m wip",
    "git add -A",
    "cd src && git reset --hard",
    "git -C /tmp/x checkout main",
    "git --no-pager stash",
    "git branch -D old",
    "git worktree add ../x",
  ];
  for (const command of writes) {
    test(`refuses ${JSON.stringify(command)} to the implementer and the reviewers`, async () => {
      const dir = repo();
      for (const agent of ["stir:implementer", "stir:reviewer", "reviewer"]) {
        const output = await hook(dir, "guard", bash(command, agent));
        assert.deepEqual(output?.hookSpecificOutput, {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason:
            "stir refused this command. Git is read-only for you (log, show, diff, status, blame): the orchestrator commits.",
        });
      }
      assert.deepEqual(hookLog(dir).at(-1), {
        time: hookLog(dir).at(-1)?.time,
        tag: "guard",
        decision: "denied",
        command,
        agent_type: "reviewer",
      });
    });
  }

  test("refuses stirctl to the subagents", async () => {
    const output = await hook(repo(), "guard", bash("/plugins/stir/bin/stirctl verify"));
    assert.equal(output?.hookSpecificOutput?.permissionDecisionReason, "stir refused this command. stirctl belongs to the orchestrator.");
  });

  for (const command of ["git log --oneline", "git diff HEAD~1", "git status", "git branch --show-current", "node --test", ""]) {
    test(`lets ${JSON.stringify(command)} through`, async () => {
      const dir = repo();
      assert.equal(await hook(dir, "guard", bash(command)), null);
      assert.deepEqual(hookLog(dir), []);
    });
  }

  test("lets a Bash input without a command through", async () => {
    assert.equal(await hook(repo(), "guard", { tool_name: "Bash", agent_type: "stir:implementer" }), null);
  });

  test("lets the orchestrator and other tools through", async () => {
    const dir = repo();
    assert.equal(await hook(dir, "guard", bash("git commit -m x", "")), null);
    assert.equal(await hook(dir, "guard", bash("git commit -m x", "general-purpose")), null);
    assert.equal(await hook(dir, "guard", { ...bash("git commit -m x"), tool_name: "Edit" }), null);
  });
});

describe("stop-reminder", () => {
  const stop = (input: object = {}) => ({
    hook_event_name: "SubagentStop",
    agent_type: "stir:implementer",
    agent_id: "agent-1",
    last_assistant_message: "I am done.",
    ...input,
  });

  test("reminds the implementer to hand back, 3 times per agent", async () => {
    const dir = project();
    for (const count of [1, 2, 3]) {
      const output = await hook(dir, "stop-reminder", stop());
      assert.equal(output?.decision, "block");
      assert.match(output?.reason ?? "", /^Your work is not handed back yet\. Call the SubagentHandback tool with your report\.\n\nThe report starts with a marker line/);
      assert.equal(lastDecision(dir), `reminded (${count}/3)`);
    }
    assert.equal(await hook(dir, "stop-reminder", stop()), null);
    assert.equal(lastDecision(dir), "ignored: reminder limit reached");
    assert.equal((await hook(dir, "stop-reminder", stop({ agent_id: "agent-2" })))?.decision, "block");
  });

  test("ignores the stop that follows a handback", async () => {
    const dir = project();
    assert.equal(await hook(dir, "stop-reminder", stop({ last_assistant_message: undefined })), null);
    assert.equal(lastDecision(dir), "ignored: stop after a handback");
  });

  test("ignores other agents", async () => {
    const dir = project();
    assert.equal(await hook(dir, "stop-reminder", stop({ agent_type: "" })), null);
    assert.equal(lastDecision(dir), "ignored: not the implementer");
  });
});

describe("log", () => {
  test("appends the hook input to the log of the repository, with its tag", async () => {
    const dir = repo();
    const input = { hook_event_name: "SubagentStart", agent_id: "agent-1", cwd: dir };
    await stirctl(dir, ["log", "--tag", "start"], JSON.stringify(input));
    await stirctl(dir, ["log"], JSON.stringify(input));
    const entries = hookLog(dir);
    assert.deepEqual(
      entries.map(({ tag, input }) => ({ tag, input })),
      [
        { tag: "start", input },
        { tag: "untagged", input },
      ],
    );
    assert.deepEqual(entries[0].env, { PATH: process.env.PATH, processCwd: process.cwd() });
    assert.match(String(entries[0].time), /^\d{4}-\d\d-\d\dT/);
  });

  test("outside a git repository, appends to the log in the plugin data directory", async () => {
    const data = tempDir();
    const saved = process.env.CLAUDE_PLUGIN_DATA;
    process.env.CLAUDE_PLUGIN_DATA = join(data, "stir");
    try {
      await stirctl(tempDir(), ["log", "--tag", "outside"], "{}");
    } finally {
      if (saved === undefined) delete process.env.CLAUDE_PLUGIN_DATA;
      else process.env.CLAUDE_PLUGIN_DATA = saved;
    }
    const entry = JSON.parse(readFileSync(join(data, "stir", "hooks.log"), "utf8"));
    assert.equal(entry.tag, "outside");
    assert.deepEqual(entry.input, {});
  });
});
