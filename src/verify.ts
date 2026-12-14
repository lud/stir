import { git, gitOk, lines, repoRoot, run, sh } from "./git.ts";
import type { Check, CheckOutput, Config, Contract } from "./state.ts";
import { StirError } from "./state.ts";

const TAIL = 80;
const SAVED_TAIL = 20;

export type CheckRun = { problems: string[]; outputs: CheckOutput[] };

function tail(text: string, count: number): string {
  const all = text.trimEnd().split("\n");
  const kept = all.slice(-count);
  const cut = all.length - kept.length;
  return (cut > 0 ? `[${cut} lines cut]\n` : "") + kept.join("\n");
}

export function pathspecs(config: Config, protect: string[] = []): string[] {
  return [...config.protected.map((glob) => `:(glob)${glob}`), ...protect.map((path) => `:(literal)${path}`)];
}

export function listTests(config: Config, cwd: string): string[] {
  if (!config.listTests) return [];
  const root = repoRoot(cwd) ?? cwd;
  return [...new Set(lines(run("sh", ["-c", config.listTests], root).stdout).map((line) => line.trim()))];
}

export function protectedChanges(config: Config, contract: Contract, cwd: string): { changed: string; untracked: string } {
  const root = repoRoot(cwd) ?? cwd;
  const { baseline } = contract;
  if (!gitOk(["cat-file", "-e", `${baseline}^{commit}`], root)) {
    throw new StirError(`baseline ${baseline} is not a commit of this repository`);
  }
  const specs = pathspecs(config, contract.protect);
  return {
    changed: git(["diff", "--name-status", baseline, "--", ...specs], root).trim(),
    untracked: git(["ls-files", "--others", "--exclude-standard", "--", ...specs], root).trim(),
  };
}

export function protectedProblems(config: Config, contract: Contract, cwd: string): string[] {
  const root = repoRoot(cwd) ?? cwd;
  const { baseline } = contract;
  const { changed, untracked } = protectedChanges(config, contract, root);
  const problems: string[] = [];
  if (changed !== "") {
    const diff = git(["diff", baseline, "--", ...pathspecs(config, contract.protect)], root);
    problems.push(
      `Protected files changed since the baseline ${baseline.slice(0, 12)}:\n${changed}\n\n` +
        `Restore them exactly as they were (the tests are the contract):\n${tail(diff, 200)}`,
    );
  }
  if (untracked !== "") {
    problems.push(`New files in protected paths, remove them:\n${untracked}`);
  }
  return problems;
}

export function testListProblems(config: Config, contract: Contract, cwd: string): string[] {
  if (!config.listTests || contract.tests.length === 0) return [];
  const current = new Set(listTests(config, cwd));
  const missing = contract.tests.filter((name) => !current.has(name));
  if (missing.length === 0) return [];
  return [`Tests of the baseline no longer found:\n${missing.map((name) => `- ${name}`).join("\n")}`];
}

export function runChecks(checks: Check[], cwd: string): CheckRun {
  const root = repoRoot(cwd) ?? cwd;
  const outputs: CheckOutput[] = [];
  for (const check of checks) {
    const result = sh(check.run, root);
    if (result.code !== 0) {
      return {
        problems: [`The check "${check.name}" failed (\`${check.run}\`, exit code ${result.code}):\n` + tail(result.stdout, TAIL)],
        outputs,
      };
    }
    outputs.push({ name: check.name, run: check.run, output: tail(result.stdout, SAVED_TAIL) });
  }
  return { problems: [], outputs };
}

export function contractProblems(config: Config, contract: Contract, cwd: string): string[] {
  return [...protectedProblems(config, contract, cwd), ...testListProblems(config, contract, cwd)];
}

export function verifyAll(config: Config, contract: Contract, cwd: string): CheckRun {
  const problems = contractProblems(config, contract, cwd);
  if (problems.length > 0) {
    return { problems: [...problems, "The checks did not run: restore the tests first."], outputs: [] };
  }
  return runChecks(config.implementerChecks, cwd);
}
