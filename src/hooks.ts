import { repoRoot } from "./git.ts";
import type { Io } from "./io.ts";
import type { CheckKind, Role, SavedChecks } from "./state.ts";
import { currentTree, logHook, readBatch, readChecks, readConfig, readCounter, recordAgent, recordedRole, saveChecks, writeCounter } from "./state.ts";
import type { UserCheck } from "./user-check.ts";
import { skippedAtStop, switchReport, userCheck } from "./user-check.ts";
import { contractProblems, protectedChanges, runChecks, verifyAll } from "./verify.ts";

const MAX_BLOCKS = 20;
const MAX_BLOCKED_REFUSALS = 3;
const MAX_STOP_REMINDERS = 3;
const IMPLEMENTER = /^stir:implementer$/;
const TEST_WRITER = /^stir:test-writer$/;

type HookInput = {
  hook_event_name?: string;
  agent_id?: string;
  agent_type?: string;
  permission_mode?: string;
  tool_name?: string;
  tool_input?: { message?: unknown; subagent_type?: unknown; to?: unknown; skill?: unknown };
  cwd?: string;
  command_name?: unknown;
  command_args?: unknown;
  [key: string]: unknown;
};

type Decide = (decision: string, detail?: string) => void;

// To be kept in sync with agents/implementer.md and agents/test-writer.md.
const CONTRACTS: Record<Role, string> = {
  implementer: `The report starts with a marker line, exactly FINISHED or BLOCKED, then a blank line, then the report:

FINISHED

<what was done, the code no test can reach and why it must exist, the excuses added>

or

BLOCKED

<the conflicting tests, by name>
<what each one demands that the other forbids>`,
  "test writer": `The report starts with a marker line, exactly FINISHED or BLOCKED, then a blank line, then the report:

FINISHED

<the test files written, the stubs added, the lines of the batch tested in another form than written, and why>

or

BLOCKED

<the lines of the batch that block you>
<why: no entry point to test them through, lines that contradict each other or the spec, a stub the spec does not define>
<what was tried>`,
};

function roleOf(agentType: unknown): Role | null {
  const type = String(agentType ?? "");
  if (IMPLEMENTER.test(type)) return "implementer";
  if (TEST_WRITER.test(type)) return "test writer";
  return null;
}

// Claude Code ignores the case, `-` and `_` in the agent type of an Agent call.
function launchedRole(subagentType: unknown): Role | null {
  const type = String(subagentType ?? "").toLowerCase().replace(/[-_]/g, "");
  if (type === "stir:implementer") return "implementer";
  if (type === "stir:testwriter") return "test writer";
  return null;
}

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

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function log(io: Io, tag: string): Promise<void> {
  const input = await readInput(io);
  logHook(hookCwd(input, io), { tag, env: environment(), input });
}

function expectStop(cwd: string, input: HookInput): void {
  writeCounter(cwd, input.agent_id ?? "unknown", "handed-back", 1);
}

function stopExpected(cwd: string, input: HookInput): boolean {
  const agentId = input.agent_id ?? "unknown";
  if (readCounter(cwd, agentId, "handed-back") === 0) return false;
  writeCounter(cwd, agentId, "handed-back", 0);
  return true;
}

function handedBack(cwd: string, input: HookInput): void {
  const agentId = input.agent_id ?? "unknown";
  for (const counter of ["blocks", "blocked-refusals", "stops"]) writeCounter(cwd, agentId, counter, 0);
  expectStop(cwd, input);
}

// An error thrown by a hook exits with 2, which Claude Code takes as a refusal.
function ignoringErrors(action: () => void): void {
  try {
    action();
  } catch {}
}

function blockedGate(io: Io, cwd: string, input: HookInput, decide: Decide): void {
  try {
    const state = readBatch(cwd);
    if (state === null) {
      handedBack(cwd, input);
      decide("allowed: BLOCKED, no baseline");
      return;
    }
    const problems = contractProblems(readConfig(cwd), state, cwd);
    if (problems.length === 0) {
      handedBack(cwd, input);
      decide("allowed: BLOCKED");
      return;
    }
    const agentId = input.agent_id ?? "unknown";
    const refusals = readCounter(cwd, agentId, "blocked-refusals") + 1;
    if (refusals > MAX_BLOCKED_REFUSALS) {
      expectStop(cwd, input);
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
    ignoringErrors(() => expectStop(cwd, input));
    decide("allowed: BLOCKED, check error", String(error));
  }
}

function refuseFinished(io: Io, cwd: string, input: HookInput, decide: Decide, problems: string[], fix: string): void {
  const agentId = input.agent_id ?? "unknown";
  if (problems.length === 0) {
    handedBack(cwd, input);
    decide("allowed: checks passed");
    return;
  }
  const blocks = readCounter(cwd, agentId, "blocks") + 1;
  if (blocks > MAX_BLOCKS) {
    expectStop(cwd, input);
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
  deny(io, `stir refused your FINISHED report (refusal ${blocks} of ${MAX_BLOCKS}): the checks failed.\n\n${problems.join("\n\n")}\n\n${fix}`);
}

function implementerFinished(io: Io, cwd: string, input: HookInput, decide: Decide): void {
  const state = readBatch(cwd);
  if (state === null) {
    decide("denied: no baseline");
    deny(
      io,
      "stir refused your FINISHED report: no baseline is recorded for this work, so the gate cannot check it. " +
        "Hand back a report starting with BLOCKED that says so.",
    );
    return;
  }
  const { problems, outputs } = verifyAll(readConfig(cwd), state, cwd);
  if (problems.length === 0) saveChecks(cwd, "implementer", outputs);
  refuseFinished(
    io,
    cwd,
    input,
    decide,
    problems,
    "Fix the production code, then hand back FINISHED again. You cannot change the tests. " +
      "If tests obviously conflict with each other (no code can make both pass), hand back a report " +
      `starting with BLOCKED instead.\n\n${CONTRACTS.implementer}`,
  );
}

function testWriterFinished(io: Io, cwd: string, input: HookInput, decide: Decide): void {
  const { problems, outputs } = runChecks(readConfig(cwd).testWriterChecks, cwd);
  if (problems.length === 0) saveChecks(cwd, "test-writer", outputs);
  refuseFinished(
    io,
    cwd,
    input,
    decide,
    problems,
    "Fix the tests or the stubs, then hand back FINISHED again. These checks do not run the tests: " +
      "the tests stay red until the implementation is written. If you cannot fix it, hand back a report " +
      `starting with BLOCKED that says why.\n\n${CONTRACTS["test writer"]}`,
  );
}

export async function gate(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  const decide: Decide = (decision, detail) => logHook(cwd, { tag: "gate", decision, detail, env: environment(), input });

  const role = input.tool_name === "SubagentHandback" ? roleOf(input.agent_type) : null;
  if (role === null) {
    decide("ignored: not the implementer nor the test writer");
    return;
  }
  const message = typeof input.tool_input?.message === "string" ? input.tool_input.message : "";
  const marker = message.split("\n")[0].trimEnd();

  if (marker === "BLOCKED") {
    if (role === "implementer") blockedGate(io, cwd, input, decide);
    else {
      ignoringErrors(() => handedBack(cwd, input));
      decide("allowed: BLOCKED");
    }
    return;
  }
  if (marker !== "FINISHED") {
    decide("denied: no marker");
    deny(io, `stir refused your report: its first line is not a marker.\n\n${CONTRACTS[role]}`);
    return;
  }

  try {
    if (role === "implementer") implementerFinished(io, cwd, input, decide);
    else testWriterFinished(io, cwd, input, decide);
  } catch (error) {
    decide("denied: error", String(error));
    deny(
      io,
      `stir could not check your FINISHED report: ${errorText(error)}\n\n` +
        "If this is not caused by your work, hand back a report starting with BLOCKED that quotes this error.",
    );
  }
}

const SWITCH_MODE = "switch the session to auto mode (Shift+Tab, or `--permission-mode auto` for a headless run)";

function modeReason(mode: string | undefined): string {
  return (
    `The permission mode of the session is \`${mode ?? "unknown"}\`, and stir needs \`auto\`: ` +
    "Claude Code gives the subagents the SubagentHandback tool in that mode only, and the gate checks their work when they call it."
  );
}

function modeProblem(mode: string | undefined, retry: string): string | null {
  if (mode === "auto") return null;
  return `${modeReason(mode)} Stop here and ask the user to ${SWITCH_MODE}, then ${retry}.`;
}

// Claude Code gives the full name of a command the user types, and the name as Claude wrote it in a Skill call.
const TYPED_STIR = /^stir:stir$/;
const CALLED_STIR = /^\/?(stir:)?stir$/;

export async function skillStart(io: Io): Promise<void> {
  const input = await readInput(io);
  const typed = input.hook_event_name === "UserPromptExpansion";
  const starts = typed ? TYPED_STIR.test(String(input.command_name)) : CALLED_STIR.test(String(input.tool_input?.skill));
  const problem = modeProblem(input.permission_mode, "load the skill again");
  if (!starts || problem === null) return;
  logHook(hookCwd(input, io), { tag: "skill-start", decision: "denied", detail: problem, env: environment(), input });
  if (typed) {
    const reason = `stir did not start. ${modeReason(input.permission_mode)} To go on, ${SWITCH_MODE}, then run the command again.`;
    io.stdout.write(JSON.stringify({ decision: "block", reason }));
  } else {
    deny(io, `stir refused to start. ${problem}`);
  }
}

function baselineProblem(cwd: string): string | null {
  const state = readBatch(cwd);
  if (state === null) {
    return "No batch is in progress: run `stirctl baseline <batch>` first. It commits the tests and records the baseline the gate checks the implementer against.";
  }
  const { changed, untracked } = protectedChanges(readConfig(cwd), state, cwd);
  const files = [changed, untracked.split("\n").filter(Boolean).map((file) => `??\t${file}`).join("\n")].filter(Boolean).join("\n");
  if (files === "") return null;
  return (
    `The protected files changed since the baseline ${state.baseline.slice(0, 12)}:\n${files}\n\n` +
    `Run \`stirctl baseline ${state.batch}\` to commit them and record a new baseline, then start the implementer. ` +
    "Without it, the gate refuses the implementer's work for your changes to the tests."
  );
}

export async function launch(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  const role = input.tool_name === "Agent" ? launchedRole(input.tool_input?.subagent_type) : null;
  if (role === null) return;
  const decide: Decide = (decision, detail) => logHook(cwd, { tag: "launch", decision, detail, env: environment(), input });
  let problem = modeProblem(input.permission_mode, "start the agent again");
  try {
    if (problem === null && role === "implementer") problem = baselineProblem(cwd);
  } catch (error) {
    problem = `stir could not check the baseline: ${errorText(error)}`;
  }
  if (problem === null) {
    decide("allowed");
    return;
  }
  decide("denied", problem);
  deny(io, `stir refused to start the ${role}. ${problem}`);
}

export async function agentStart(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  const role = roleOf(input.agent_type);
  if (role === null || input.agent_id === undefined) return;
  let decision = "recorded";
  try {
    recordAgent(repoRoot(cwd) ?? cwd, input.agent_id, role, String(input.session_id));
  } catch (error) {
    decision = `not recorded: ${errorText(error)}`;
  }
  logHook(cwd, { tag: "agent-start", decision, agent_id: input.agent_id, agent_type: input.agent_type });
}

function recipientRole(cwd: string, to: string): Role | null {
  const root = repoRoot(cwd);
  try {
    return root === null ? null : recordedRole(root, to);
  } catch {
    return null;
  }
}

export async function resume(io: Io): Promise<void> {
  const input = await readInput(io);
  if (input.tool_name !== "SendMessage" || input.permission_mode === "auto") return;
  const cwd = hookCwd(input, io);
  const role = recipientRole(cwd, String(input.tool_input?.to));
  const problem = modeProblem(input.permission_mode, "send the message again");
  if (role === null || problem === null) return;
  logHook(cwd, { tag: "resume", decision: "denied", detail: problem, env: environment(), input });
  deny(io, `stir refused to resume the ${role}. ${problem}`);
}

const GUARDED = /^stir:(implementer|test-writer|test-list-reviewer|test-code-reviewer|impl-code-reviewer)$/;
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

  const role = roleOf(input.agent_type);
  if (role === null) {
    decide("ignored: not the implementer nor the test writer");
    return;
  }
  let count: number;
  try {
    if (stopExpected(cwd, input)) {
      decide("ignored: stop after a handback");
      return;
    }
    const agentId = input.agent_id ?? "unknown";
    count = readCounter(cwd, agentId, "stops") + 1;
    writeCounter(cwd, agentId, "stops", count);
  } catch (error) {
    decide(`ignored: ${errorText(error)}`);
    return;
  }
  if (count > MAX_STOP_REMINDERS) {
    decide("ignored: reminder limit reached");
    return;
  }
  decide(`reminded (${count}/${MAX_STOP_REMINDERS})`);
  io.stdout.write(
    JSON.stringify({
      decision: "block",
      reason: `Your work is not handed back yet. Call the SubagentHandback tool with your report.\n\n${CONTRACTS[role]}`,
    }),
  );
}

const REVIEWED_CHECKS: Record<string, { kind: CheckKind; intro: string }> = {
  "stir:test-code-reviewer": {
    kind: "test-writer",
    intro:
      "These checks run on the tests before any implementation exists, and they passed on the code you review. " +
      "They do not run the tests: the tests are red by design until the implementation is written.",
  },
  "stir:impl-code-reviewer": {
    kind: "implementer",
    intro: "These checks gate the implementation, and they passed on the code you review.",
  },
};

function checksContext(intro: string, saved: SavedChecks, fresh: boolean): string {
  const results = saved.outputs
    .map((check) => `### ${check.name}\n\nCommand: \`${check.run}\`\n\n\`\`\`\n${check.output === "" ? "(no output)" : check.output}\n\`\`\``)
    .join("\n\n");
  const status = fresh
    ? `${intro} Do not run them again: what they cover is settled, and a finding about it is not needed.`
    : "These checks of the project passed on an earlier state of the code: the code changed since. " +
      "Their results may not hold for the code you review: run a check again if a finding depends on it.";
  return (
    `## The checks of the project\n\n${status}\n\n` +
    "Each check below shows its name and command, as configured in the project, and the end of its output: " +
    "a line `[N lines cut]` at the top means the earlier lines were left out.\n\n" +
    results
  );
}

export async function reviewContext(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  const decide = (decision: string) => logHook(cwd, { tag: "review-context", decision, agent_type: input.agent_type });
  const reviewer = REVIEWED_CHECKS[String(input.agent_type ?? "")];
  if (reviewer === undefined) return;
  let saved: SavedChecks | null;
  let fresh: boolean;
  try {
    saved = readChecks(cwd, reviewer.kind);
    fresh = saved !== null && saved.tree === currentTree(cwd);
  } catch (error) {
    decide(`skipped: ${errorText(error)}`);
    return;
  }
  if (saved === null || saved.outputs.length === 0) {
    decide("skipped: no check results");
    return;
  }
  decide(fresh ? "injected" : "injected: stale");
  io.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: checksContext(reviewer.intro, saved, fresh) },
    }),
  );
}

export async function userCheckHook(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  let result: UserCheck;
  try {
    if (skippedAtStop(cwd)) return;
    result = userCheck(cwd, true);
  } catch (error) {
    logHook(cwd, { tag: "user-check-hook", decision: "error", detail: errorText(error) });
    io.stdout.write(JSON.stringify({ systemMessage: `stir: the user checks could not run: ${errorText(error)}` }));
    return;
  }
  if (result.outcome !== "failed") return;
  logHook(cwd, { tag: "user-check-hook", decision: "failed", detail: result.problems.join("\n\n") });
  io.stdout.write(
    JSON.stringify({
      decision: "block",
      reason:
        "stir ran the user checks of this project (`stirctl config userChecks`) when you ended your turn, and one failed.\n\n" +
        `${result.problems.join("\n\n")}\n\n` +
        "Fix it, then end your turn. If it is not yours to fix now (work in progress the user left, " +
        "the tests of a stir batch that `stirctl baseline` has not committed yet), say so and end your turn: " +
        "the user checks report a failure once for the same files.",
    }),
  );
}

export async function userCheckSwitch(io: Io): Promise<void> {
  const input = await readInput(io);
  const cwd = hookCwd(input, io);
  let report: string;
  try {
    report = switchReport(cwd, String(input.command_args ?? "").trim());
  } catch (error) {
    report = `The user checks could not be switched: ${errorText(error)}`;
  }
  io.stdout.write(
    JSON.stringify({
      decision: "block",
      reason: report,
      hookSpecificOutput: { hookEventName: "UserPromptExpansion", suppressOriginalPrompt: true },
    }),
  );
}
