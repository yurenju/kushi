// Shared plumbing for the hook entry points: read the event, run a command, answer.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { binPath, spawnPlan } from "../command.ts";
import { parseState, type CommandOutcome, type HookOutput, type StopState } from "./decisions.ts";

/** The hook event Claude Code sends on stdin. Unknown shapes read as an empty object. */
export const readEvent = (): Readonly<Record<string, unknown>> => {
  const parsed: unknown = JSON.parse(readFileSync(0, "utf8") || "{}");
  return typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
};

export const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null
    ? Object.entries(value).find(([k]) => k === key)?.[1]
    : undefined;

const git = (cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv): string | undefined => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  return result.status === 0 ? result.stdout.trim() : undefined;
};

/**
 * The checkout the agent is working in. In a git worktree session
 * `CLAUDE_PROJECT_DIR` points at the main checkout, so prefer the event's
 * `cwd` and climb to its repository root.
 */
export const workDir = (event: Readonly<Record<string, unknown>>): string => {
  const cwd = event["cwd"];
  const start =
    typeof cwd === "string" ? cwd : (process.env["CLAUDE_PROJECT_DIR"] ?? process.cwd());
  return git(start, ["rev-parse", "--show-toplevel"]) ?? start;
};

/** The commit a ref names, or undefined when it does not resolve. */
export const commitOf = (dir: string, ref: string): string | undefined =>
  git(dir, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);

/** No changes, staged or not, and no untracked files that are not ignored. */
export const isClean = (dir: string): boolean =>
  git(dir, ["status", "--porcelain", "--untracked-files=normal"]) === "";

/**
 * Update `origin/main` from the remote. Never prompts for credentials and gives
 * up after a while, so an offline or unauthenticated host only skips the sync.
 */
export const fetchMain = (dir: string): void => {
  spawnSync("git", ["fetch", "--quiet", "origin", "main"], {
    cwd: dir,
    stdio: "ignore",
    timeout: 20_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
};

/** Fast-forward the checked-out branch to a commit; false when that is not a fast-forward. */
export const fastForward = (dir: string, to: string): boolean =>
  git(dir, ["merge", "--ff-only", "--quiet", to]) !== undefined;

export const changedFiles = (dir: string, from: string, to: string): readonly string[] =>
  (git(dir, ["diff", "--name-only", from, to]) ?? "").split("\n").filter((file) => file !== "");

export const runCommand = (
  cwd: string,
  command: string,
  args: readonly string[],
): CommandOutcome => {
  const plan = spawnPlan(process.platform, command, args);
  const result = spawnSync(plan.command, plan.args, {
    cwd,
    shell: plan.shell,
    encoding: "utf8",
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
  });
  // A command that could not start has no output of its own; say why instead.
  const output =
    result.error === undefined ? `${result.stdout}${result.stderr}` : String(result.error);
  return { passed: result.status === 0, output: output.trim() };
};

export const runFastCheck = (cwd: string): CommandOutcome =>
  runCommand(cwd, process.execPath, ["scripts/check.ts", "--fast"]);

export const bin = (dir: string, name: string): string => binPath(process.platform, dir, name);

/**
 * A hash of every unignored file in the working tree, tracked or not: the
 * real index is copied, so it is left untouched and unchanged files hash fast.
 */
export const treeHash = (dir: string): string | undefined => {
  const index = git(dir, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (index === undefined) return undefined;
  const scratch = path.join(tmpdir(), `kushi-index-${process.pid}`);
  try {
    if (existsSync(index)) copyFileSync(index, scratch);
    const env = { GIT_INDEX_FILE: scratch };
    if (git(dir, ["add", "--all"], env) === undefined) return undefined;
    return git(dir, ["write-tree"], env);
  } finally {
    rmSync(scratch, { force: true });
  }
};

/** Where one session's hook state lives: inside this checkout's own git dir. */
const statePath = (dir: string, sessionId: string): string | undefined => {
  const hooks = git(dir, ["rev-parse", "--path-format=absolute", "--git-path", "kushi-hooks"]);
  return hooks === undefined ? undefined : path.join(hooks, `${sessionId}.json`);
};

export const sessionId = (event: Readonly<Record<string, unknown>>): string => {
  const id = event["session_id"];
  return typeof id === "string" && /^[\w-]+$/.test(id) ? id : "unknown";
};

export const readState = (dir: string, session: string): StopState => {
  const file = statePath(dir, session);
  if (file === undefined || !existsSync(file)) return {};
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  return parseState(parsed);
};

export const writeState = (dir: string, session: string, state: StopState): void => {
  const file = statePath(dir, session);
  if (file === undefined) return;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state)}\n`);
};

export const answer = (output: HookOutput | undefined): void => {
  if (output !== undefined) process.stdout.write(`${JSON.stringify(output)}\n`);
};
