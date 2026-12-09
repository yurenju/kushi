// SessionStart hook: bring a freshly created worktree up to the latest
// origin/main, then record the tree the session starts from and whether
// `pnpm check:fast` passes there, so the Stop hook can tell the agent's
// breakage from breakage that was already there.
//
// The sync runs here, before the baseline, rather than in a hook of its own:
// hooks for one event run in parallel, so the baseline could catch the tree
// from before the fast-forward.
import { needsInstall, sessionStartDecision, syncPlan, type Sync } from "./decisions.ts";
import {
  answer,
  changedFiles,
  commitOf,
  fastForward,
  fetchMain,
  isClean,
  readEvent,
  runCommand,
  runFastCheck,
  sessionId,
  treeHash,
  workDir,
  writeState,
} from "./io.ts";

const syncWithMain = (dir: string): Sync | undefined => {
  const head = commitOf(dir, "HEAD");
  if (head === undefined) return undefined;
  const remoteBefore = commitOf(dir, "origin/main");
  if (head !== remoteBefore) return undefined; // not a fresh worktree; skip the fetch too
  const clean = isClean(dir);
  if (!clean) return undefined;
  fetchMain(dir);
  const plan = syncPlan({ head, clean, remoteBefore, remoteAfter: commitOf(dir, "origin/main") });
  if (plan._tag === "Stay" || !fastForward(dir, plan.to)) return undefined;
  if (needsInstall(changedFiles(dir, plan.from, plan.to))) {
    runCommand(dir, "pnpm", ["install", "--frozen-lockfile"]);
  }
  return { from: plan.from, to: plan.to };
};

const event = readEvent();
const dir = workDir(event);
const sync = syncWithMain(dir);
const tree = treeHash(dir);

if (tree !== undefined) {
  const { output, state } = sessionStartDecision(tree, runFastCheck(dir), sync);
  writeState(dir, sessionId(event), state);
  answer(output);
}
