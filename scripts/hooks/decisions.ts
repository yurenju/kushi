// Pure decisions behind the Claude Code hooks in .claude/settings.json.
import path from "node:path";

export type CommandOutcome = { readonly passed: boolean; readonly output: string };

/** JSON a hook prints on stdout; Claude Code reads `decision`, `reason`, and `systemMessage`. */
export type HookOutput = {
  readonly decision?: "block";
  readonly reason?: string;
  readonly systemMessage?: string;
  readonly hookSpecificOutput?: {
    readonly hookEventName: "SessionStart";
    readonly additionalContext: string;
  };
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

/** A snapshot of the working tree (`git write-tree` over every unignored file) and its check result. */
export type CheckRecord = { readonly tree: string } & CommandOutcome;

/**
 * What the hooks remember for one session: the tree it started from (and
 * whether `pnpm check:fast` passed there; undefined when unknown), and the
 * last tree the Stop hook checked.
 */
export type StopState = {
  readonly baseline?: { readonly tree: string; readonly passed: boolean | undefined };
  readonly last?: CheckRecord;
};

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? { ...value } : {};

/** Read hook state back from JSON; anything malformed is dropped, as if never recorded. */
export const parseState = (json: unknown): StopState => {
  const { baseline, last } = record(json);
  const b = record(baseline);
  const l = record(last);
  return {
    ...(typeof b["tree"] === "string" &&
    (typeof b["passed"] === "boolean" || b["passed"] === undefined)
      ? { baseline: { tree: b["tree"], passed: b["passed"] } }
      : {}),
    ...(typeof l["tree"] === "string" &&
    typeof l["passed"] === "boolean" &&
    typeof l["output"] === "string"
      ? { last: { tree: l["tree"], passed: l["passed"], output: l["output"] } }
      : {}),
  };
};

const lastLine = (output: string): string => output.trim().split("\n").at(-1) ?? "";

/**
 * Where a new session's checkout stands: its HEAD, whether the working tree is
 * clean, and the commit `origin/main` named before and after a fetch
 * (undefined when it could not be resolved).
 */
export type StartPoint = {
  readonly head: string;
  readonly clean: boolean;
  readonly remoteBefore: string | undefined;
  readonly remoteAfter: string | undefined;
};

/** A fast-forward of the session's branch from one commit to another. */
export type Sync = { readonly from: string; readonly to: string };

export type SyncPlan = { readonly _tag: "Stay" } | ({ readonly _tag: "FastForward" } & Sync);

/**
 * The desktop app branches a session's worktree from the cached `origin/main`
 * without fetching. Move the branch to the fetched `origin/main` only when it
 * is untouched: clean, and still at the commit `origin/main` named before the
 * fetch. A branch started elsewhere or already worked on stays put.
 */
export const syncPlan = ({ head, clean, remoteBefore, remoteAfter }: StartPoint): SyncPlan =>
  clean && remoteAfter !== undefined && head === remoteBefore && remoteAfter !== head
    ? { _tag: "FastForward", from: head, to: remoteAfter }
    : { _tag: "Stay" };

const DEPENDENCY_FILES = new Set(["package.json", "pnpm-lock.yaml"]);

/** After a fast-forward: reinstall when the files that pin dependencies changed. */
export const needsInstall = (changedFiles: readonly string[]): boolean =>
  changedFiles.some((file) => DEPENDENCY_FILES.has(file));

const short = (commit: string): string => commit.slice(0, 7);

/**
 * At session start: record the baseline, say whether the worktree was
 * fast-forwarded, and flag a check that is already failing.
 */
export const sessionStartDecision = (
  tree: string,
  check: CommandOutcome,
  sync?: Sync,
): { readonly output: HookOutput | undefined; readonly state: StopState } => {
  const state = { baseline: { tree, passed: check.passed } };
  const synced =
    sync === undefined
      ? undefined
      : {
          message: `Fast-forwarded this worktree to the latest origin/main (${short(sync.from)} → ${short(sync.to)}).`,
          context: `Before this session started, its branch was fast-forwarded from ${sync.from} to the latest origin/main, ${sync.to}.`,
        };
  const failing = check.passed
    ? undefined
    : {
        message:
          `pnpm check:fast already fails before any work in this session: ${lastLine(check.output)}. ` +
          "The Stop hook will remind, not block, until it passes.",
        context:
          "`pnpm check:fast` already fails at the start of this session, before you changed anything. " +
          "This is not your doing; mention it to the user, and fix it only if they ask.\n\n" +
          check.output,
      };
  const notes = [synced, failing].filter((note) => note !== undefined);
  if (notes.length === 0) return { output: undefined, state };
  return {
    state,
    output: {
      systemMessage: notes.map((note) => note.message).join(" "),
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: notes.map((note) => note.context).join("\n\n"),
      },
    },
  };
};

const stillFails = (output: string): HookOutput => ({
  systemMessage:
    "pnpm check:fast still fails after the agent was blocked once; the work is not passing. " +
    `${lastLine(output)}. Run \`pnpm check:fast\` for details.`,
});

/**
 * Before the agent stops: run `pnpm check:fast` only when the working tree
 * changed since the session started and since the last check. Block once when
 * the agent's change breaks a check that passed at the start; if it was
 * already blocked, let it stop rather than loop and warn the user. A check
 * that already failed at the start only earns a reminder.
 */
export const stopDecision = ({
  state,
  tree,
  stopHookActive,
  runCheck,
}: {
  readonly state: StopState;
  readonly tree: string;
  readonly stopHookActive: boolean;
  readonly runCheck: () => CommandOutcome;
}): { readonly output: HookOutput | undefined; readonly state: StopState } => {
  const { baseline, last } = state;
  if (baseline === undefined) {
    return { output: undefined, state: { ...state, baseline: { tree, passed: undefined } } };
  }
  if (tree === baseline.tree) return { output: undefined, state };
  if (last?.tree === tree) {
    const warn = stopHookActive && !last.passed;
    return { output: warn ? stillFails(last.output) : undefined, state };
  }

  const check = runCheck();
  const next = { ...state, last: { tree, ...check } };
  if (check.passed) return { output: undefined, state: next };
  if (baseline.passed === false) {
    return {
      state: next,
      output: {
        systemMessage:
          "pnpm check:fast fails, but it already failed when this session started, so the agent was not blocked. " +
          `${lastLine(check.output)}.`,
      },
    };
  }
  if (stopHookActive) return { output: stillFails(check.output), state: next };
  return {
    state: next,
    output: {
      decision: "block",
      reason:
        "pnpm check:fast failed. Fix the problems below, then run `pnpm check:fast` again.\n" +
        "If the failure is not caused by your change, do not fix it; say so in your report.\n" +
        "If you cannot make it pass, say plainly in your report that `pnpm check:fast` fails and which step and error it is stuck on.\n\n" +
        check.output,
    },
  };
};
