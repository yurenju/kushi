import { describe, expect, test } from "vitest";
import {
  checkFor,
  fastSteps,
  limitFromEnv,
  report,
  runSteps,
  slowTestsWarning,
  STATIC_STEPS,
  STEPS,
  type Step,
  type StepResult,
} from "./check.ts";

const FAST_STEPS = fastSteps({ serverTests: true });

const stepNamed = (name: string) => STEPS.find((candidate) => candidate.name === name);
const [typecheck, format, lint, tests] = [
  stepNamed("typecheck"),
  stepNamed("format"),
  stepNamed("lint"),
  stepNamed("test"),
];

describe("pnpm check report", () => {
  test("is a single line when every step passes", () => {
    const results = STEPS.map((step) => ({ step, ok: true, output: "lots of noise" }));
    expect(report(results)).toBe(
      "pnpm check passed (routes, typecheck, format, lint, switch-defaults, translations, test)",
    );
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

  test("says how to pass on a failing test the change did not cause, but not in CI", () => {
    const failing = (step: typeof tests) =>
      step === undefined ? [] : [{ step, ok: false, output: "FAIL" }];
    expect(report(failing(tests))).toContain("pnpm flaky:observe");
    expect(report(failing(lint))).not.toContain("pnpm flaky:observe");
    expect(report(failing(tests), "pnpm check", true)).not.toContain("pnpm flaky:observe");
  });

  test("says how to fix the formatting right below the files it lists, in CI too", () => {
    const results = [
      { step: format, ok: false, output: "src/a.ts (0ms)\n" },
      { step: lint, ok: false, output: "src/a.ts:1:1: error" },
    ].flatMap(({ step, ...rest }) => (step === undefined ? [] : [{ step, ...rest }]));
    for (const ci of [false, true]) {
      expect(report(results, "pnpm check", ci)).toContain(
        "src/a.ts (0ms)\nRun `pnpm format` to fix it, then run this check again.\n\n✗ lint failed",
      );
    }
  });

  test("does not say to format when formatting passed, or was stopped before it could tell", () => {
    const withFormat = (result: Omit<StepResult, "step">) =>
      report(
        STEPS.map((step) =>
          step === format ? { step, ...result } : { step, ok: step !== lint, output: "" },
        ),
      );
    expect(withFormat({ ok: true, output: "" })).not.toContain("pnpm format");
    const stopped = { limitMinutes: 10, running: [] };
    const text = withFormat({ ok: false, output: "", stopped });
    expect(text).toContain("✗ format failed");
    expect(text).not.toContain("pnpm format");
  });

  test("says a step was stopped at the limit, and shows where it was stuck", () => {
    const output = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    const stopped = (running: readonly string[]) =>
      report(
        STEPS.filter((step) => step === tests).map((step) => ({
          step,
          ok: false,
          output,
          stopped: { limitMinutes: 10, running },
        })),
      );
    const text = stopped(["src/a.test.ts (node)", "src/b.test.tsx (browser (chromium))"]);
    expect(text).toContain("✗ test failed (pnpm exec vitest run");
    expect(text).toContain("over 10 minutes");
    expect(text).toContain("  src/a.test.ts (node)\n  src/b.test.tsx (browser (chromium))");
    // The end of the output is what it was doing, not the beginning.
    expect(text).toContain("line 399");
    expect(text).not.toContain("line 0\n");
    // The list of failed tests it reads is only written when a run ends.
    expect(text).not.toContain("pnpm flaky:observe");
    expect(stopped([])).toContain("No test file was running");
  });

  test("truncates a very long failure", () => {
    const output = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    const text = report(STEPS.slice(0, 1).map((step) => ({ step, ok: false, output })));
    expect(text).toContain("… 250 more lines");
    expect(text).not.toContain("line 399");
  });
});

describe("route tree", () => {
  test("is regenerated before the type check, so a new route file never type-checks stale", () => {
    for (const steps of [STEPS, FAST_STEPS]) {
      expect(steps[0]).toEqual({ name: "routes", command: ["tsr", "generate"], cwd: "apps/web" });
      expect(steps[1]?.name).toBe("typecheck");
    }
  });
});

describe("pnpm check", () => {
  test("checks every file's formatting, not only the files an agent's Edit or Write touched", () => {
    for (const steps of [STEPS, FAST_STEPS]) {
      expect(steps.find((step) => step.name === "format")?.command).toEqual(["oxfmt", "--check"]);
    }
  });

  test("checks that every text of the interface is translated", () => {
    for (const steps of [STEPS, FAST_STEPS]) {
      expect(steps.find((step) => step.name === "translations")?.command).toEqual([
        "node",
        "scripts/translations/check.ts",
      ]);
    }
  });

  test("checks that an exhaustive switch's default is unreachable(...), which lint alone cannot", () => {
    for (const steps of [STEPS, FAST_STEPS]) {
      expect(steps.find((step) => step.name === "switch-defaults")?.command).toEqual([
        "node",
        "scripts/switch-defaults.ts",
      ]);
    }
  });

  test("runs the Node, server, and browser tests, leaving the timing gates to pnpm test:perf", () => {
    expect(tests?.command).toEqual([
      "vitest",
      "run",
      "--project",
      "node",
      "--project",
      "server",
      "--project",
      "browser",
      "--reporter",
      "agent",
      "--reporter",
      "./scripts/flaky/reporter.ts",
    ]);
  });
});

describe("pnpm check:fast", () => {
  const testCommand = (serverTests: boolean) =>
    fastSteps({ serverTests }).find((step) => step.name === "test")?.command;

  test("runs the Node tests, leaving the browser tests to pnpm check and CI", () => {
    expect(testCommand(false)).toEqual([
      "vitest",
      "run",
      "--project",
      "node",
      "--reporter",
      "agent",
      "--reporter",
      "./scripts/flaky/reporter.ts",
    ]);
  });

  test("runs the server's tests too when the change can break them", () => {
    expect(testCommand(true)).toEqual([
      "vitest",
      "run",
      "--project",
      "node",
      "--project",
      "server",
      "--reporter",
      "agent",
      "--reporter",
      "./scripts/flaky/reporter.ts",
    ]);
  });

  test("keeps every other step of pnpm check", () => {
    expect(FAST_STEPS.map((step) => step.name)).toEqual([
      "routes",
      "typecheck",
      "format",
      "lint",
      "switch-defaults",
      "translations",
      "test",
    ]);
  });

  test("names itself in the report", () => {
    const results = FAST_STEPS.map((step) => ({ step, ok: true, output: "" }));
    expect(report(results, "pnpm check:fast")).toBe(
      "pnpm check:fast passed (routes, typecheck, format, lint, switch-defaults, translations, test)",
    );
  });
});

/** The steps a command line asks for; none when it is no good. */
const stepsFor = (...argv: readonly string[]): readonly Step[] => {
  const check = checkFor(argv);
  return check.ok ? check.steps : [];
};

/** The Vitest projects a check's test step runs. */
const projectsOf = (steps: readonly Step[]): readonly string[] => {
  const command = steps.find((step) => step.name === "test")?.command ?? [];
  return command.filter((_, i) => command[i - 1] === "--project");
};

describe("the parts CI splits pnpm check into", () => {
  test("are together the whole check: no step and no test project is left out or run twice", () => {
    const rest = stepsFor("--no-browser");
    const browser = stepsFor("--browser-shard", "1/3");
    expect(rest.map((step) => step.name)).toEqual(STEPS.map((step) => step.name));
    expect(browser.map((step) => step.name)).toEqual(["test"]);
    expect([...projectsOf(rest), ...projectsOf(browser)]).toEqual(projectsOf(STEPS));
  });

  test("hand Vitest the shard they are asked for", () => {
    expect(stepsFor("--browser-shard", "2/3")[0]?.command.join(" ")).toContain("--shard 2/3");
  });

  test("record the tests that needed a retry", () => {
    for (const steps of [stepsFor("--no-browser"), stepsFor("--browser-shard", "1/3")]) {
      expect(steps.at(-1)?.command.slice(-2)).toEqual([
        "--reporter",
        "./scripts/flaky/reporter.ts",
      ]);
    }
  });

  test("a shard that is missing or malformed runs nothing, rather than everything", () => {
    for (const argv of [["--browser-shard"], ["--browser-shard", "2"], ["--browser-shard", "/3"]]) {
      const check = checkFor(argv);
      expect(check.ok ? "" : check.reason).toContain("--browser-shard");
    }
  });

  test("arguments it does not know, or that do not go together, run nothing either", () => {
    for (const argv of [
      ["--browser-shard=1/3"],
      ["--no-browser", "--browser-shard", "1/3"],
      ["--fats"],
    ]) {
      expect(checkFor(argv)).toEqual({
        ok: false,
        reason: `Unknown arguments: ${argv.join(" ")}. Use none, --static, --fast, --no-browser, or --browser-shard 2/3.`,
      });
    }
  });

  test("a failed shard points at the log its output already went to, instead of repeating it", () => {
    const text = report(
      stepsFor("--browser-shard", "1/3").map((step) => ({
        step,
        ok: false,
        output: "✓ a.test.ts",
      })),
      "pnpm check --browser-shard 1/3",
      true,
    );
    expect(text).toContain("above");
    expect(text).not.toContain("✓ a.test.ts");
  });

  test("a shard that was stopped still names the test files running then", () => {
    const text = report(
      stepsFor("--browser-shard", "1/3").map((step) => ({
        step,
        ok: false,
        output: "",
        stopped: { limitMinutes: 10, running: ["src/b.test.tsx (browser (firefox))"] },
      })),
    );
    expect(text).toContain("  src/b.test.tsx (browser (firefox))");
  });
});

describe("the warning about slow tests", () => {
  const took = (name: string, minutes: number) =>
    STEPS.filter((step) => step.name === name).map((step) => ({
      step,
      ok: true,
      output: "",
      minutes,
    }));

  test("shows in CI once the tests take over 7 minutes", () => {
    expect(slowTestsWarning(took("test", 7.26), true)).toMatch(
      /^::warning title=[^:]+::.*7\.3 min/,
    );
    expect(slowTestsWarning(took("test", 7), true)).toBeUndefined();
  });

  test("is only about the tests, and only for CI", () => {
    expect(slowTestsWarning(took("lint", 9), true)).toBeUndefined();
    expect(slowTestsWarning(took("test", 9), false)).toBeUndefined();
  });
});

describe("when a step before the tests fails", () => {
  /** Runs `steps` where the named ones fail, and says which ones ran. */
  const runWith = async (steps: readonly Step[], failing: readonly string[], ci = false) => {
    const ran: string[] = [];
    const results = await runSteps(
      steps,
      (step) => {
        ran.push(step.name);
        return Promise.resolve({ step, ok: !failing.includes(step.name), output: step.name });
      },
      ci,
    );
    return { ran, results };
  };

  test("every other step before the tests still runs, but the tests do not", async () => {
    for (const steps of [STEPS, FAST_STEPS]) {
      const { ran } = await runWith(steps, ["typecheck"]);
      expect(ran).toEqual([
        "routes",
        "typecheck",
        "format",
        "lint",
        "switch-defaults",
        "translations",
      ]);
    }
  });

  test("the report says the tests did not run", async () => {
    const { results } = await runWith(STEPS, ["typecheck", "lint"]);
    const text = report(results);
    expect(text).toContain("The tests did not run");
    expect(text).not.toContain("pnpm flaky:observe");
    expect(text.split("\n").at(-1)).toBe("pnpm check failed: typecheck, lint");
  });

  test("in CI the tests run all the same, so one run shows everything", async () => {
    const { ran, results } = await runWith(STEPS, ["lint"], true);
    expect(ran).toEqual(STEPS.map((step) => step.name));
    expect(report(results, "pnpm check", true)).not.toContain("The tests did not run");
  });

  test("the tests run when all of those pass", async () => {
    const { ran, results } = await runWith(STEPS, ["test"]);
    expect(ran).toEqual(STEPS.map((step) => step.name));
    expect(report(results)).not.toContain("The tests did not run");
  });
});

describe("pnpm check:static", () => {
  test("is every step of pnpm check but the tests", () => {
    expect(STATIC_STEPS).toEqual(STEPS.filter((step) => step.name !== "test"));
  });

  test("says nothing about tests when it fails: it never runs them", () => {
    const results = STATIC_STEPS.map((step) => ({ step, ok: step !== lint, output: "" }));
    expect(report(results, "pnpm check:static")).not.toContain("The tests did not run");
  });
});

describe("the step limit", () => {
  test("is the default unless KUSHI_CHECK_LIMIT_MINUTES gives another", () => {
    expect(limitFromEnv(undefined)).toEqual({ ok: true, minutes: 10 });
    expect(limitFromEnv("")).toEqual({ ok: true, minutes: 10 });
    expect(limitFromEnv("45")).toEqual({ ok: true, minutes: 45 });
    expect(limitFromEnv("0.5")).toEqual({ ok: true, minutes: 0.5 });
  });

  test("rejects a value that is not a usable number of minutes", () => {
    for (const value of ["10m", "0", "-1", "Infinity", "99999"]) {
      expect(limitFromEnv(value)).toEqual({
        ok: false,
        reason: `KUSHI_CHECK_LIMIT_MINUTES is "${value}"; use a number of minutes above 0, up to 1440.`,
      });
    }
  });
});
