import { describe, expect, test } from "vitest";
import { FAST_STEPS, report, STEPS } from "./check.ts";

const [typecheck, lint, tests] = STEPS;

describe("pnpm check report", () => {
  test("is a single line when every step passes", () => {
    const results = STEPS.map((step) => ({ step, ok: true, output: "lots of noise" }));
    expect(report(results)).toBe("pnpm check passed (typecheck, lint, test)");
  });

  test("shows only the failing steps' output and names them last", () => {
    const results = [
      { step: typecheck, ok: true, output: "typecheck noise" },
      { step: lint, ok: false, output: "src/a.ts:1:1: error kushi(no-throw)\n" },
      { step: tests, ok: false, output: "FAIL src/a.test.ts" },
    ].flatMap(({ step, ...rest }) => (step === undefined ? [] : [{ step, ...rest }]));
    const text = report(results);
    expect(text).not.toContain("typecheck noise");
    expect(text).toContain(
      "✗ lint failed (pnpm exec oxlint --type-aware --format agent)\nsrc/a.ts:1:1",
    );
    expect(text).toContain("FAIL src/a.test.ts");
    expect(text.split("\n").at(-1)).toBe("pnpm check failed: lint, test");
  });

  test("truncates a very long failure", () => {
    const output = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    const text = report(STEPS.slice(0, 1).map((step) => ({ step, ok: false, output })));
    expect(text).toContain("… 250 more lines");
    expect(text).not.toContain("line 399");
  });
});

describe("pnpm check:fast", () => {
  test("runs only the Node tests, leaving the browser tests to pnpm check and CI", () => {
    const vitest = FAST_STEPS.find((step) => step.name === "test");
    expect(vitest?.command).toEqual(["vitest", "run", "--project", "node", "--reporter", "agent"]);
    expect(FAST_STEPS.map((step) => step.name)).toEqual(["typecheck", "lint", "test"]);
  });

  test("names itself in the report", () => {
    const results = FAST_STEPS.map((step) => ({ step, ok: true, output: "" }));
    expect(report(results, "pnpm check:fast")).toBe(
      "pnpm check:fast passed (typecheck, lint, test)",
    );
  });
});
