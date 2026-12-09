// Pure decisions behind the Claude Code hooks in .claude/settings.json.
import path from "node:path";

export type CommandOutcome = { readonly passed: boolean; readonly output: string };

/** JSON a hook prints on stdout; Claude Code reads `decision`, `reason`, and `systemMessage`. */
export type HookOutput = {
  readonly decision?: "block";
  readonly reason?: string;
  readonly systemMessage?: string;
};

const FORMATTABLE = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".jsonc",
  ".md",
  ".css",
  ".html",
  ".yml",
  ".yaml",
]);
const LINTABLE = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);

const isProjectFile = (file: string, projectDir: string): boolean => {
  const relative = path.relative(projectDir, file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return false;
  return !relative.split(path.sep).includes("node_modules");
};

export const shouldFormat = (file: string, projectDir: string): boolean =>
  isProjectFile(file, projectDir) && FORMATTABLE.has(path.extname(file));

export const shouldLint = (file: string, projectDir: string): boolean =>
  isProjectFile(file, projectDir) && LINTABLE.has(path.extname(file));

/** After an edit: silent when lint passes, otherwise hand the agent the errors to fix now. */
export const lintFeedback = (file: string, lint: CommandOutcome): HookOutput | undefined =>
  lint.passed
    ? undefined
    : {
        decision: "block",
        reason: `Lint errors in ${file}. Fix them before moving on:\n${lint.output}`,
      };

/**
 * Before the agent stops: block once when `pnpm check` fails. If it was
 * already blocked and the check still fails, let it stop rather than loop,
 * and tell the user the work is not passing.
 */
export const stopDecision = (
  check: CommandOutcome,
  stopHookActive: boolean,
): HookOutput | undefined => {
  if (check.passed) return undefined;
  if (stopHookActive) {
    const summary = check.output.trim().split("\n").at(-1) ?? "";
    return {
      systemMessage:
        "pnpm check still fails after the agent was blocked once; the work is not passing. " +
        `${summary}. Run \`pnpm check\` for details.`,
    };
  }
  return {
    decision: "block",
    reason:
      "pnpm check failed. Fix the problems below, then run `pnpm check` again.\n" +
      "If you cannot make it pass, say plainly in your report that `pnpm check` fails and which step and error it is stuck on.\n\n" +
      check.output,
  };
};
