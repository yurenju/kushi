// Shared plumbing for the hook entry points: read the event, run a command, answer.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CommandOutcome, HookOutput } from "./decisions.ts";

export const projectDir = process.env["CLAUDE_PROJECT_DIR"] ?? process.cwd();

/** The hook event Claude Code sends on stdin. Unknown shapes read as an empty object. */
export const readEvent = (): Readonly<Record<string, unknown>> => {
  const parsed: unknown = JSON.parse(readFileSync(0, "utf8") || "{}");
  return typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
};

export const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null
    ? Object.entries(value).find(([k]) => k === key)?.[1]
    : undefined;

export const runCommand = (command: string, args: readonly string[]): CommandOutcome => {
  const result = spawnSync(command, args, {
    cwd: projectDir,
    encoding: "utf8",
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
  });
  return { passed: result.status === 0, output: `${result.stdout}${result.stderr}`.trim() };
};

export const bin = (name: string): string => path.join(projectDir, "node_modules", ".bin", name);

export const answer = (output: HookOutput | undefined): void => {
  if (output !== undefined) process.stdout.write(`${JSON.stringify(output)}\n`);
};
