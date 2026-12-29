import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { writeCounter } from "../src/state.ts";
import { handback, head, hook, hookLog, lastDecision, project, repo, started, stirctl, tempDir, write } from "./helpers.ts";

function bash(command: string, agent_type = "stir:implementer"): object {
  return { hook_event_name: "PreToolUse", tool_name: "Bash", agent_type, agent_id: "agent-1", tool_input: { command } };
}

const AGENTS = [
  "stir:implementer",
  "stir:test-writer",
  "stir:test-list-reviewer",
  "stir:test-code-reviewer",
  "stir:impl-code-reviewer",
];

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
    test(`refuses ${JSON.stringify(command)} to the agents of stir`, async () => {
      const dir = repo();
      for (const agent of AGENTS) {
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
        agent_type: "stir:impl-code-reviewer",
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

  test("lets the agents of the project with the same names as those of stir through", async () => {
    const dir = repo();
    for (const agent of AGENTS) {
      assert.equal(await hook(dir, "guard", bash("git commit -m x", agent.replace("stir:", ""))), null, agent);
    }
  });

  test("lets the orchestrator and other tools through", async () => {
    const dir = repo();
    assert.equal(await hook(dir, "guard", bash("git commit -m x", "")), null);
    assert.equal(await hook(dir, "guard", bash("git commit -m x", "general-purpose")), null);
    assert.equal(await hook(dir, "guard", { ...bash("git commit -m x"), tool_name: "Edit" }), null);
  });
});

describe("launch", () => {
  const agent = (subagent_type: string, input: object = {}) => ({
    hook_event_name: "PreToolUse",
    tool_name: "Agent",
    permission_mode: "auto",
    tool_input: { description: "Implement", prompt: "Implement the item", subagent_type },
    ...input,
  });
  const reason = (output: Awaited<ReturnType<typeof hook>>) => {
    assert.equal(output?.hookSpecificOutput?.permissionDecision, "deny");
    return output?.hookSpecificOutput?.permissionDecisionReason;
  };

  test("lets the implementer start on the recorded baseline", async () => {
    const dir = await started();
    write(dir, { "src/stub.txt": "stub\n" });
    assert.equal(await hook(dir, "launch", agent("stir:implementer")), null);
    assert.equal(lastDecision(dir), "allowed");
  });

  test("lets the test writer start with no batch in progress", async () => {
    const dir = project();
    assert.equal(await hook(dir, "launch", agent("stir:test-writer")), null);
    assert.equal(lastDecision(dir), "allowed");
  });

  for (const permission_mode of ["default", "acceptEdits", "plan", "dontAsk", "bypassPermissions", undefined]) {
    test(`refuses the test writer and the implementer in the permission mode ${permission_mode}`, async () => {
      const dir = await started();
      for (const [type, role] of [["stir:test-writer", "test writer"], ["stir:implementer", "implementer"]]) {
        assert.equal(
          reason(await hook(dir, "launch", agent(type, { permission_mode }))),
          `stir refused to start the ${role}. The permission mode of the session is \`${permission_mode ?? "unknown"}\`, and stir needs \`auto\`: ` +
            "Claude Code gives the subagents the SubagentHandback tool in that mode only, and the gate checks their work when they call it. " +
            "Stop here and ask the user to switch the session to auto mode (Shift+Tab, or `--permission-mode auto` for a headless run), then start the agent again.",
        );
        assert.equal(lastDecision(dir), "denied");
      }
    });
  }

  test("recognizes the spellings of the agent types Claude Code accepts", async () => {
    const dir = project();
    for (const type of ["Stir:Implementer", "STIR:IMPLEMENTER", "stir:imple-menter"]) {
      assert.match(reason(await hook(dir, "launch", agent(type))) ?? "", /^stir refused to start the implementer\. No batch is in progress/, type);
    }
    for (const type of ["stir:test_writer", "stir:testwriter", "Stir:Test-Writer"]) {
      const output = await hook(dir, "launch", agent(type, { permission_mode: "default" }));
      assert.match(reason(output) ?? "", /^stir refused to start the test writer\. The permission mode/, type);
    }
  });

  test("lets every other agent start in any permission mode", async () => {
    const dir = project();
    const others = ["stir:test-list-reviewer", "stir:test-code-reviewer", "stir:impl-code-reviewer", "general-purpose", "implementer", "Implementer", "test-writer", "test_writer"];
    for (const type of others) assert.equal(await hook(dir, "launch", agent(type, { permission_mode: "default" })), null, type);
    assert.deepEqual(hookLog(dir), []);
  });

  test("refuses the implementer when no batch is in progress", async () => {
    const dir = project();
    assert.equal(
      reason(await hook(dir, "launch", agent("stir:implementer"))),
      "stir refused to start the implementer. No batch is in progress: run `stirctl baseline <batch>` first. " +
        "It commits the tests and records the baseline the gate checks the implementer against.",
    );
    assert.equal(lastDecision(dir), "denied");
  });

  test("refuses the implementer when the tests changed since the baseline", async () => {
    const dir = await started();
    write(dir, { "test/a.test": "changed\n", "test/b.test": "new\n" });
    assert.equal(
      reason(await hook(dir, "launch", agent("stir:implementer"))),
      `stir refused to start the implementer. The protected files changed since the baseline ${head(dir).slice(0, 12)}:\n` +
        "M\ttest/a.test\n??\ttest/b.test\n\n" +
        "Run `stirctl baseline demo` to commit them and record a new baseline, then start the implementer. " +
        "Without it, the gate refuses the implementer's work for your changes to the tests.",
    );
    assert.equal(lastDecision(dir), "denied");
  });

  test("refuses the implementer when a path given to --protect changed", async () => {
    const dir = project();
    write(dir, { "test/a.test": "a\n", "docs/list.md": "- a\n" });
    await stirctl(dir, ["baseline", "demo", "--protect", "docs/list.md"]);
    write(dir, { "docs/list.md": "- b\n" });
    assert.match(reason(await hook(dir, "launch", agent("stir:implementer"))) ?? "", /M\tdocs\/list\.md/);
  });

  test("refuses the implementer when the baseline cannot be checked", async () => {
    const dir = await started();
    write(dir, { ".claude/stir.json": "{}" });
    assert.match(
      reason(await hook(dir, "launch", agent("stir:implementer"))) ?? "",
      /^stir refused to start the implementer\. stir could not check the baseline: .*"protected" must list at least one glob$/,
    );
  });

  test("lets other agents and tools through", async () => {
    const dir = project();
    assert.equal(await hook(dir, "launch", agent("general-purpose")), null);
    assert.equal(await hook(dir, "launch", agent("implementer")), null);
    assert.equal(await hook(dir, "launch", { ...agent("stir:implementer"), tool_name: "Bash" }), null);
    assert.equal(await hook(dir, "launch", { hook_event_name: "PreToolUse", tool_name: "Agent" }), null);
    assert.deepEqual(hookLog(dir), []);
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

  test("reminds the test writer with its contract", async () => {
    const dir = project();
    const output = await hook(dir, "stop-reminder", stop({ agent_type: "stir:test-writer" }));
    assert.equal(output?.decision, "block");
    assert.match(output?.reason ?? "", /<the lines of the batch that block you>/);
  });

  const FINISHED = "FINISHED\n\nDone.";
  const BLOCKED = "BLOCKED\n\nThe test first is wrong.";
  const finished = async () => {
    const dir = await started();
    write(dir, { "src/done.txt": "done\n" });
    return dir;
  };
  const accepted: { decision: string; report: string; setup: () => Promise<string>; agent_type?: string }[] = [
    { decision: "allowed: checks passed", report: FINISHED, setup: finished },
    { decision: "allowed: checks passed", report: FINISHED, setup: async () => project(), agent_type: "stir:test-writer" },
    { decision: "allowed: BLOCKED", report: BLOCKED, setup: () => started() },
    { decision: "allowed: BLOCKED", report: BLOCKED, setup: async () => project(), agent_type: "stir:test-writer" },
    { decision: "allowed: BLOCKED, no baseline", report: BLOCKED, setup: async () => project() },
    {
      decision: "allowed: BLOCKED, check error",
      report: BLOCKED,
      setup: async () => {
        const dir = await started();
        write(dir, { ".claude/stir.json": "{}" });
        return dir;
      },
    },
    {
      decision: "allowed: BLOCKED with the tests changed, refusal limit reached",
      report: BLOCKED,
      setup: async () => {
        const dir = await started();
        write(dir, { "test/a.test": "changed\n" });
        writeCounter(dir, "agent-1", "blocked-refusals", 3);
        return dir;
      },
    },
    {
      decision: "allowed: refusal limit reached",
      report: FINISHED,
      setup: async () => {
        const dir = await started();
        writeCounter(dir, "agent-1", "blocks", 20);
        return dir;
      },
    },
  ];
  for (const { decision, report, setup, agent_type = "stir:implementer" } of accepted) {
    test(`ignores the stop after a handback of ${agent_type} the gate let through (${decision}), once`, async () => {
      const dir = await setup();
      await hook(dir, "gate", handback(report, { agent_type }));
      assert.equal(lastDecision(dir), decision);
      assert.equal(await hook(dir, "stop-reminder", stop({ agent_type, last_assistant_message: report })), null);
      assert.equal(lastDecision(dir), "ignored: stop after a handback");
      const resumed = await hook(dir, "stop-reminder", stop({ agent_type }));
      assert.equal(resumed?.decision, "block");
      assert.equal(lastDecision(dir), "reminded (1/3)");
    });
  }

  test("reminds after a handback the gate refused", async () => {
    const dir = await started();
    await hook(dir, "gate", handback(FINISHED));
    assert.equal(lastDecision(dir), "denied: checks failed (1/20)");
    assert.equal((await hook(dir, "stop-reminder", stop({ last_assistant_message: FINISHED })))?.decision, "block");
  });

  test("reminds an agent when another one handed back", async () => {
    const dir = await finished();
    await hook(dir, "gate", handback(FINISHED));
    assert.equal((await hook(dir, "stop-reminder", stop({ agent_id: "agent-2" })))?.decision, "block");
    assert.equal(await hook(dir, "stop-reminder", stop({ last_assistant_message: FINISHED })), null);
  });

  test("lets a BLOCKED and its stop through outside a git repository", async () => {
    const data = tempDir();
    const saved = process.env.CLAUDE_PLUGIN_DATA;
    process.env.CLAUDE_PLUGIN_DATA = data;
    try {
      for (const agent_type of ["stir:implementer", "stir:test-writer"]) {
        const dir = tempDir();
        assert.equal(await hook(dir, "gate", handback(BLOCKED, { agent_type })), null);
        assert.equal(await hook(dir, "stop-reminder", stop({ agent_type, last_assistant_message: BLOCKED })), null);
      }
    } finally {
      if (saved === undefined) delete process.env.CLAUDE_PLUGIN_DATA;
      else process.env.CLAUDE_PLUGIN_DATA = saved;
    }
    assert.match(readFileSync(join(data, "hooks.log"), "utf8"), /"decision":"ignored: git rev-parse --absolute-git-dir failed/);
  });

  test("ignores other agents", async () => {
    const dir = project();
    assert.equal(await hook(dir, "stop-reminder", stop({ agent_type: "" })), null);
    assert.equal(lastDecision(dir), "ignored: not the implementer nor the test writer");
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
