import type { Io } from "./io.ts";
import { logHook, readConfig, readCounter, readItem, writeCounter } from "./state.ts";
import { protectedChanges, protectedProblems, testListProblems, verifyAll } from "./verify.ts";

const MAX_BLOCKS = 20;
const MAX_BLOCKED_REFUSALS = 3;
const MAX_STOP_REMINDERS = 3;
const IMPLEMENTER = /^(stir:)?implementer$/;

type HookInput = {
  hook_event_name?: string;
  agent_id?: string;
  agent_type?: string;
  tool_name?: string;
  tool_input?: { message?: unknown; subagent_type?: unknown };
  last_assistant_message?: unknown;
  cwd?: string;
  [key: string]: unknown;
};

// To be kept in sync with agents/implementer.md content.
const CONTRACT = `The report starts with a marker line, exactly FINISHED or BLOCKED, then a blank line, then the report:

FINISHED

<what was done, the excuses added with their reasons, your notes on the tests>

or

BLOCKED

<the failing tests, by name>
<why the test is wrong, or contradicts another test or the spec>
<what was tried>`;

async function readInput(io: Io): Promise<HookInput> {
  const chunks: Buffer[] = [];
  for await (const chunk of io.stdin) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString("utf8");
  return text.trim() === "" ? {} : (JSON.parse(text) as HookInput);
}

function hookCwd(input: HookInput, io: Io): string {
  return typeof input.cwd === "string" ? input.cwd : io.cwd;
}

function environment(): Record<string, string | undefined> {
  return {
    PATH: process.env.PATH,
    CLAUDE_PLUGIN_ROOT: process.env.CLAUDE_PLUGIN_ROOT,
    CLAUDE_PLUGIN_DATA: process.env.CLAUDE_PLUGIN_DATA,
    processCwd: process.cwd(),
  };
}

function deny(io: Io, reason: string): void {
  io.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
    }),
  );
}

export async function log(io: Io, tag: string): Promise<void> {
  const input = await readInput(io);
  logHook(hookCwd(input, io), { tag, env: environment(), input });
}

function blockedGate(io: Io, cwd: string, input: HookInput, decide: (decision: string, detail?: string) => void): void {
  try {
    const item = readItem(cwd);
    if (item === null) {
      decide("allowed: BLOCKED, no baseline");
      return;
    }
    const config = readConfig(cwd);
    const problems = [
      ...protectedProblems(config, item.baseline, cwd),
      ...testListProblems(config, item.tests, cwd),
    ];
    if (problems.length === 0) {
      decide("allowed: BLOCKED");
      return;
    }
    const agentId = input.agent_id ?? "unknown";
    const refusals = readCounter(cwd, agentId, "blocked-refusals") + 1;
    if (refusals > MAX_BLOCKED_REFUSALS) {
      decide("allowed: BLOCKED with the tests changed, refusal limit reached", problems.join("\n\n"));
      io.stdout.write(
        JSON.stringify({
          systemMessage:
            "stir: a BLOCKED report was let through with the protected paths changed: " +
            "restore them (`git diff <baseline> -- <protected paths>`) before you change the tests.",
        }),
      );
      return;
    }
    writeCounter(cwd, agentId, "blocked-refusals", refusals);
    decide(`denied: BLOCKED with the tests changed (${refusals}/${MAX_BLOCKED_REFUSALS})`, problems.join("\n\n"));
    deny(
      io,
      `stir refused your BLOCKED report (refusal ${refusals} of ${MAX_BLOCKED_REFUSALS}): ` +
        "the tests must be as the baseline left them when you hand back, BLOCKED included.\n\n" +
        problems.join("\n\n") +
        "\n\nRestore them, then hand back again. Describe in the report the change to the tests you think is needed.",
    );
  } catch (error) {
    decide("allowed: BLOCKED, check error", String(error));
  }
}

export async function gate(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  const decide = (decision: string, detail?: string) =>
    logHook(cwd, { tag: "gate", decision, detail, env: environment(), input });

  if (input.tool_name !== "SubagentHandback" || !IMPLEMENTER.test(input.agent_type ?? "")) {
    decide("ignored: not the implementer");
    return;
  }
  const message = typeof input.tool_input?.message === "string" ? input.tool_input.message : "";
  const marker = message.split("\n")[0].trimEnd();

  if (marker === "BLOCKED") {
    blockedGate(io, cwd, input, decide);
    return;
  }
  if (marker !== "FINISHED") {
    decide("denied: no marker");
    deny(io, `stir refused your report: its first line is not a marker.\n\n${CONTRACT}`);
    return;
  }

  try {
    const item = readItem(cwd);
    if (item === null) {
      decide("denied: no baseline");
      deny(
      io,
        "stir refused your FINISHED report: no baseline is recorded for this work, so the gate cannot check it. " +
          "Hand back a report starting with BLOCKED that says so.",
      );
      return;
    }
    const problems = verifyAll(readConfig(cwd), item.baseline, item.tests, cwd);
    const agentId = input.agent_id ?? "unknown";
    if (problems.length === 0) {
      writeCounter(cwd, agentId, "blocks", 0);
      decide("allowed: checks passed");
      return;
    }
    const blocks = readCounter(cwd, agentId, "blocks") + 1;
    if (blocks > MAX_BLOCKS) {
      decide("allowed: refusal limit reached", problems.join("\n\n"));
      io.stdout.write(
        JSON.stringify({
          systemMessage: `stir: a FINISHED report was let through after ${MAX_BLOCKS} refusals; the checks still fail.`,
        }),
      );
      return;
    }
    writeCounter(cwd, agentId, "blocks", blocks);
    decide(`denied: checks failed (${blocks}/${MAX_BLOCKS})`, problems.join("\n\n"));
    deny(
      io,
      `stir refused your FINISHED report (refusal ${blocks} of ${MAX_BLOCKS}): the checks failed.\n\n` +
        problems.join("\n\n") +
        "\n\nFix the production code, then hand back FINISHED again. You cannot change the tests. " +
        "If a test cannot pass (it is wrong, or contradicts another test or the spec), hand back a report " +
        `starting with BLOCKED instead.\n\n${CONTRACT}`,
    );
  } catch (error) {
    decide("denied: error", String(error));
    deny(
      io,
      `stir could not check your FINISHED report: ${error instanceof Error ? error.message : String(error)}\n\n` +
        "If this is not caused by your work, hand back a report starting with BLOCKED that quotes this error.",
    );
  }
}

function launchProblem(cwd: string): string | null {
  const item = readItem(cwd);
  if (item === null) {
    return "No item is in progress: run `stirctl start <item>` first. It commits the tests and records the baseline the gate checks the implementer against.";
  }
  const { changed, untracked } = protectedChanges(readConfig(cwd), item.baseline, cwd);
  const files = [changed, untracked.split("\n").filter(Boolean).map((file) => `??\t${file}`).join("\n")].filter(Boolean).join("\n");
  if (files === "") return null;
  return (
    `The tests changed since the baseline ${item.baseline.slice(0, 12)}:\n${files}\n\n` +
    `Run \`stirctl start ${item.item}\` to commit them and record a new baseline, then start the implementer. ` +
    "Without it, the gate refuses the implementer's work for your changes to the tests."
  );
}

export async function launch(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  if (input.tool_name !== "Agent" || !IMPLEMENTER.test(String(input.tool_input?.subagent_type ?? ""))) return;
  const decide = (decision: string, detail?: string) =>
    logHook(cwd, { tag: "launch", decision, detail, env: environment(), input });
  let problem: string | null;
  try {
    problem = launchProblem(cwd);
  } catch (error) {
    problem = `stir could not check the baseline: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (problem === null) {
    decide("allowed");
    return;
  }
  decide("denied", problem);
  deny(io, `stir refused to start the implementer. ${problem}`);
}

const GUARDED = /^(stir:)?(implementer|reviewer)$/;
const GIT_WRITE =
  /\bgit\s+(?:-[Cc]\s+\S+\s+|-\S+\s+)*(add|commit|reset|checkout|switch|restore|stash|rebase|merge|push|pull|rm|mv|cherry-pick|revert|update-ref|tag|clean|am|apply|worktree|branch\s+-[dDmMcC])\b/;
const STIRCTL = /\bstirctl\b/;

export async function guard(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  if (input.tool_name !== "Bash" || !GUARDED.test(input.agent_type ?? "")) return;
  const command = String((input.tool_input as { command?: unknown } | undefined)?.command ?? "");
  const reason = GIT_WRITE.test(command)
    ? "Git is read-only for you (log, show, diff, status, blame): the orchestrator commits."
    : STIRCTL.test(command)
      ? "stirctl belongs to the orchestrator."
      : null;
  if (reason === null) return;
  logHook(cwd, { tag: "guard", decision: "denied", command, agent_type: input.agent_type });
  deny(io, `stir refused this command. ${reason}`);
}

export async function stopReminder(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  const decide = (decision: string) => logHook(cwd, { tag: "stop-reminder", decision, env: environment(), input });

  if (!IMPLEMENTER.test(input.agent_type ?? "")) {
    decide("ignored: not the implementer");
    return;
  }
  if (input.last_assistant_message === undefined) {
    decide("ignored: stop after a handback");
    return;
  }
  const agentId = input.agent_id ?? "unknown";
  const count = readCounter(cwd, agentId, "stops") + 1;
  writeCounter(cwd, agentId, "stops", count);
  if (count > MAX_STOP_REMINDERS) {
    decide("ignored: reminder limit reached");
    return;
  }
  decide(`reminded (${count}/${MAX_STOP_REMINDERS})`);
  io.stdout.write(
    JSON.stringify({
      decision: "block",
      reason: `Your work is not handed back yet. Call the SubagentHandback tool with your report.\n\n${CONTRACT}`,
    }),
  );
}
