import { describe, expect, test } from "vitest";
import { lintFeedback, shouldFormat, shouldLint, stopDecision } from "./decisions.ts";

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

describe("Stop hook", () => {
  const failing = { passed: false, output: "✗ test failed\n...\n\npnpm check failed: test" };

  test("lets the agent stop when pnpm check passes", () => {
    expect(stopDecision({ passed: true, output: "ok" }, false)).toBeUndefined();
  });

  test("blocks the first time with the failure summary and how to report it", () => {
    const decision = stopDecision(failing, false);
    expect(decision).toMatchObject({ decision: "block" });
    expect(decision?.reason).toContain(failing.output);
    expect(decision?.reason).toMatch(/say plainly in your report/);
  });

  test("lets the agent stop after it was already blocked, and warns the user", () => {
    const decision = stopDecision(failing, true);
    expect(decision).not.toHaveProperty("decision");
    expect(decision?.systemMessage).toMatch(/pnpm check still fails/);
    expect(decision?.systemMessage).toContain("pnpm check failed: test");
  });
});
