import { describe, expect, test } from "vitest";
import {
  lintFeedback,
  needsInstall,
  parseState,
  sessionStartDecision,
  shouldFormat,
  shouldLint,
  stopDecision,
  syncPlan,
  type CommandOutcome,
  type StartPoint,
  type StopState,
} from "./decisions.ts";

const PROJECT = "/repo";

describe("which edited files the PostToolUse hook touches", () => {
  test.each([
    ["/repo/src/core/vault.ts", true, true],
    ["/repo/src/app/App.tsx", true, true],
    ["/repo/docs/agents/errors.md", true, false],
    ["/repo/package.json", true, false],
    ["/repo/node_modules/x/index.ts", false, false],
    ["/elsewhere/notes.ts", false, false],
    ["/repo/LICENSE", false, false],
  ])("%s → format %s, lint %s", (file, format, lint) => {
    expect(shouldFormat(file, PROJECT)).toBe(format);
    expect(shouldLint(file, PROJECT)).toBe(lint);
  });
});

describe("PostToolUse lint feedback", () => {
  test("says nothing when lint passes", () => {
    expect(lintFeedback("src/a.ts", { passed: true, output: "" })).toBeUndefined();
  });

  test("blocks with the lint output so the agent fixes it now", () => {
    const output = "src/a.ts:1:1: error kushi(no-throw): ...";
    expect(lintFeedback("src/a.ts", { passed: false, output })).toEqual({
      decision: "block",
      reason: `Lint errors in src/a.ts. Fix them before moving on:\n${output}`,
    });
  });
});

describe("SessionStart hook records the baseline", () => {
  test("stays quiet and records a passing baseline", () => {
    const { output, state } = sessionStartDecision("tree-a", { passed: true, output: "ok" });
    expect(output).toBeUndefined();
    expect(state).toEqual({ baseline: { tree: "tree-a", passed: true } });
  });

  test("tells the agent and the user when the check already fails at the start", () => {
    const outcome = { passed: false, output: "✗ lint failed\n...\n\npnpm check:fast failed: lint" };
    const { output, state } = sessionStartDecision("tree-a", outcome);
    expect(state).toEqual({ baseline: { tree: "tree-a", passed: false } });
    expect(output?.systemMessage).toContain("pnpm check:fast failed: lint");
    expect(output?.hookSpecificOutput?.additionalContext).toContain(outcome.output);
  });
});

describe("SessionStart hook brings a fresh worktree up to date", () => {
  const before = "aaa";
  const after = "bbb";
  const fresh: StartPoint = { head: before, clean: true, remoteBefore: before, remoteAfter: after };

  test("fast-forwards a clean worktree that still sits where the default branch was", () => {
    expect(syncPlan(fresh)).toEqual({ _tag: "FastForward", from: before, to: after });
  });

  test("stays when the fetch brought nothing new", () => {
    expect(syncPlan({ ...fresh, remoteAfter: before })).toEqual({ _tag: "Stay" });
  });

  test("stays when the branch started somewhere else or already has commits", () => {
    expect(syncPlan({ ...fresh, head: "ccc" })).toEqual({ _tag: "Stay" });
  });

  test("stays when the working tree has changes", () => {
    expect(syncPlan({ ...fresh, clean: false })).toEqual({ _tag: "Stay" });
  });

  test("stays when the default branch cannot be resolved, before or after the fetch", () => {
    expect(syncPlan({ ...fresh, remoteBefore: undefined })).toEqual({ _tag: "Stay" });
    expect(syncPlan({ ...fresh, remoteAfter: undefined })).toEqual({ _tag: "Stay" });
  });

  test.each([
    [["pnpm-lock.yaml"], true],
    [["package.json", "src/a.ts"], true],
    [["src/a.ts", "docs/x.md"], false],
    [["sub/package.json"], false],
    [[], false],
  ])("%j changed → reinstall %s", (files, install) => {
    expect(needsInstall(files)).toBe(install);
  });

  test("tells the user and the agent which commits the worktree moved between", () => {
    const { output } = sessionStartDecision(
      "tree-a",
      { passed: true, output: "ok" },
      {
        from: "aaaaaaaaaa",
        to: "bbbbbbbbbb",
      },
    );
    expect(output?.systemMessage).toMatch(/aaaaaaa.*bbbbbbb/);
    expect(output?.hookSpecificOutput?.additionalContext).toMatch(/origin\/main/);
  });

  test("still reports a failing check after fast-forwarding", () => {
    const { output } = sessionStartDecision(
      "tree-a",
      { passed: false, output: "pnpm check:fast failed: lint" },
      { from: "aaaaaaaaaa", to: "bbbbbbbbbb" },
    );
    expect(output?.systemMessage).toMatch(/aaaaaaa.*bbbbbbb/);
    expect(output?.systemMessage).toContain("pnpm check:fast failed: lint");
    expect(output?.hookSpecificOutput?.additionalContext).toContain("already fails");
  });
});

describe("Stop hook", () => {
  const passing: CommandOutcome = { passed: true, output: "pnpm check:fast passed" };
  const failing: CommandOutcome = {
    passed: false,
    output: "✗ test failed\n...\n\npnpm check:fast failed: test",
  };
  const cleanStart: StopState = { baseline: { tree: "base", passed: true } };
  const brokenStart: StopState = { baseline: { tree: "base", passed: false } };

  const stop = (
    state: StopState,
    tree: string,
    outcome: CommandOutcome,
    stopHookActive = false,
  ): ReturnType<typeof stopDecision> & { readonly ran: number } => {
    let ran = 0;
    const result = stopDecision({
      state,
      tree,
      stopHookActive,
      runCheck: () => {
        ran += 1;
        return outcome;
      },
    });
    return { ...result, ran };
  };

  test("skips the check when nothing changed since the session started", () => {
    const result = stop(cleanStart, "base", failing);
    expect(result.ran).toBe(0);
    expect(result.output).toBeUndefined();
  });

  test("without a baseline, records one and skips the check", () => {
    const result = stop({}, "now", failing);
    expect(result.ran).toBe(0);
    expect(result.output).toBeUndefined();
    expect(result.state.baseline).toEqual({ tree: "now", passed: undefined });
  });

  test("checks changed work and lets the agent stop when it passes", () => {
    const result = stop(cleanStart, "edited", passing);
    expect(result.ran).toBe(1);
    expect(result.output).toBeUndefined();
    expect(result.state.last).toEqual({ tree: "edited", ...passing });
  });

  test("blocks once when the agent's change breaks a check that passed at the start", () => {
    const result = stop(cleanStart, "edited", failing);
    expect(result.output).toMatchObject({ decision: "block" });
    expect(result.output?.reason).toContain(failing.output);
    expect(result.output?.reason).toMatch(/say plainly in your report/);
  });

  test("lets the agent stop after it was already blocked, and warns the user", () => {
    const result = stop(cleanStart, "edited-again", failing, true);
    expect(result.output).not.toHaveProperty("decision");
    expect(result.output?.systemMessage).toMatch(/still fails/);
    expect(result.output?.systemMessage).toContain("pnpm check:fast failed: test");
  });

  test("warns without rerunning when the agent was blocked and changed nothing", () => {
    const state = { ...cleanStart, last: { tree: "edited", ...failing } };
    const result = stop(state, "edited", passing, true);
    expect(result.ran).toBe(0);
    expect(result.output).not.toHaveProperty("decision");
    expect(result.output?.systemMessage).toMatch(/still fails/);
  });

  test("does not recheck a tree it already checked on an earlier turn", () => {
    const state = { ...cleanStart, last: { tree: "edited", ...failing } };
    const result = stop(state, "edited", failing);
    expect(result.ran).toBe(0);
    expect(result.output).toBeUndefined();
  });

  test("only reminds, never blocks, when the check already failed at the start", () => {
    const result = stop(brokenStart, "edited", failing);
    expect(result.output).not.toHaveProperty("decision");
    expect(result.output?.systemMessage).toMatch(/already failed when this session started/);
    expect(result.output?.systemMessage).toContain("pnpm check:fast failed: test");
  });
});

describe("hook state read back from disk", () => {
  test("keeps well-formed fields", () => {
    const state = {
      baseline: { tree: "a", passed: true },
      last: { tree: "b", passed: false, output: "x" },
    };
    expect(parseState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  test("keeps an unknown baseline result", () => {
    expect(parseState({ baseline: { tree: "a" } })).toEqual({
      baseline: { tree: "a", passed: undefined },
    });
  });

  test("drops anything malformed", () => {
    expect(parseState({ baseline: { tree: 1 }, last: "nope" })).toEqual({});
    expect(parseState(null)).toEqual({});
  });
});
