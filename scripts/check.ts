// `pnpm check`: the one command that says whether a change is correct.
// Runs the type check, lint, and tests in order and prints only what failed.
import { spawn } from "node:child_process";

export type Step = { readonly name: string; readonly command: readonly string[] };

export const STEPS: readonly Step[] = [
  { name: "typecheck", command: ["tsc", "-b", "--pretty", "false"] },
  { name: "lint", command: ["oxlint", "--type-aware", "--format", "agent"] },
  { name: "test", command: ["vitest", "run", "--reporter", "agent"] },
];

export type StepResult = { readonly step: Step; readonly ok: boolean; readonly output: string };

const MAX_LINES_PER_STEP = 150;

const run = (step: Step): Promise<StepResult> =>
  new Promise((resolve) => {
    const [bin = "", ...args] = step.command;
    const child = spawn("pnpm", ["exec", bin, ...args], {
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", (error) => resolve({ step, ok: false, output: String(error) }));
    child.on("close", (code) => resolve({ step, ok: code === 0, output }));
  });

const truncate = (text: string): string => {
  const lines = text.trim().split("\n");
  if (lines.length <= MAX_LINES_PER_STEP) return lines.join("\n");
  const hidden = lines.length - MAX_LINES_PER_STEP;
  return [...lines.slice(0, MAX_LINES_PER_STEP), `… ${hidden} more lines`].join("\n");
};

/** The report `pnpm check` prints: one line when everything passes, otherwise each failure's output. */
export const report = (results: readonly StepResult[]): string => {
  const failed = results.filter((result) => !result.ok);
  if (failed.length === 0) {
    return `pnpm check passed (${results.map((result) => result.step.name).join(", ")})`;
  }
  const sections = failed.map(
    (result) =>
      `✗ ${result.step.name} failed (pnpm exec ${result.step.command.join(" ")})\n` +
      truncate(result.output),
  );
  const names = failed.map((result) => result.step.name).join(", ");
  return [...sections, `pnpm check failed: ${names}`].join("\n\n");
};

const main = async (): Promise<void> => {
  const results: StepResult[] = [];
  for (const step of STEPS) results.push(await run(step));
  const ok = results.every((result) => result.ok);
  (ok ? process.stdout : process.stderr).write(`${report(results)}\n`);
  process.exitCode = ok ? 0 : 1;
};

if (import.meta.main) await main();
