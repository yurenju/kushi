import { describe, expect, test } from "vitest";
import { binPath, spawnPlan } from "./command.ts";

describe("spawning a command on each platform", () => {
  test("runs the command directly outside Windows", () => {
    expect(spawnPlan("linux", "pnpm", ["exec", "tsc", "-b"])).toEqual({
      command: "pnpm",
      args: ["exec", "tsc", "-b"],
      shell: false,
    });
  });

  test("goes through the shell on Windows, where pnpm and .bin tools are .cmd shims", () => {
    expect(spawnPlan("win32", "pnpm", ["exec", "tsc", "-b"])).toEqual({
      command: "pnpm exec tsc -b",
      args: [],
      shell: true,
    });
  });

  test("quotes Windows arguments that hold spaces", () => {
    const plan = spawnPlan("win32", String.raw`C:\My Repo\node_modules\.bin\oxfmt.cmd`, [
      String.raw`C:\My Repo\src\a.ts`,
    ]);
    expect(plan.command).toBe(
      String.raw`"C:\My Repo\node_modules\.bin\oxfmt.cmd" "C:\My Repo\src\a.ts"`,
    );
  });
});

describe("where a dependency's executable lives", () => {
  test("is the extensionless script outside Windows", () => {
    expect(binPath("linux", "/repo", "oxfmt")).toBe("/repo/node_modules/.bin/oxfmt");
  });

  test("is the .cmd shim on Windows", () => {
    expect(binPath("win32", String.raw`C:\repo`, "oxfmt")).toBe(
      String.raw`C:\repo\node_modules\.bin\oxfmt.cmd`,
    );
  });
});
