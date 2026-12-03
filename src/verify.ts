import { git, gitOk, lines, repoRoot, sh } from "./git.ts";
import type { Check, Config } from "./state.ts";
import { StirError } from "./state.ts";

const TAIL = 80;

function tail(text: string, count: number): string {
  const all = text.trimEnd().split("\n");
  const kept = all.slice(-count);
  const cut = all.length - kept.length;
  return (cut > 0 ? `[${cut} lines cut]\n` : "") + kept.join("\n");
}

function pathspecs(config: Config): string[] {
  return config.protected.map((glob) => `:(glob)${glob}`);
}

export function listTests(config: Config, cwd: string): string[] {
  if (!config.listTests) return [];
  const root = repoRoot(cwd) ?? cwd;
  return [...new Set(lines(sh(config.listTests, root).stdout).map((line) => line.trim()))];
}

export function protectedChanges(config: Config, baseline: string, cwd: string): { changed: string; untracked: string } {
  const root = repoRoot(cwd) ?? cwd;
  if (!gitOk(["cat-file", "-e", `${baseline}^{commit}`], root)) {
    throw new StirError(`baseline ${baseline} is not a commit of this repository`);
  }
  const specs = pathspecs(config);
  return {
    changed: git(["diff", "--name-status", baseline, "--", ...specs], root).trim(),
    untracked: git(["ls-files", "--others", "--exclude-standard", "--", ...specs], root).trim(),
  };
}

export function protectedProblems(config: Config, baseline: string, cwd: string): string[] {
  const root = repoRoot(cwd) ?? cwd;
  const { changed, untracked } = protectedChanges(config, baseline, root);
  const problems: string[] = [];
  if (changed !== "") {
    const diff = git(["diff", baseline, "--", ...pathspecs(config)], root);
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

export function testListProblems(config: Config, baselineTests: string[], cwd: string): string[] {
  if (!config.listTests || baselineTests.length === 0) return [];
  const current = new Set(listTests(config, cwd));
  const missing = baselineTests.filter((name) => !current.has(name));
  if (missing.length === 0) return [];
  return [`Tests of the baseline no longer found:\n${missing.map((name) => `- ${name}`).join("\n")}`];
}

export function checkProblems(checks: Check[], cwd: string): string[] {
  const root = repoRoot(cwd) ?? cwd;
  for (const check of checks) {
    const result = sh(check.run, root);
    if (result.code !== 0) {
      return [
        `The check "${check.name}" failed (\`${check.run}\`, exit code ${result.code}):\n` +
          tail(result.stdout, TAIL),
      ];
    }
  }
  return [];
}

export function verifyAll(config: Config, baseline: string, baselineTests: string[], cwd: string): string[] {
  const problems = [...protectedProblems(config, baseline, cwd), ...testListProblems(config, baselineTests, cwd)];
  if (problems.length > 0) {
    return [...problems, "The checks did not run: restore the tests first."];
  }
  return checkProblems(config.implementerChecks, cwd);
}
