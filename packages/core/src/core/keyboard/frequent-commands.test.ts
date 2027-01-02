import { describe, expect, test } from "vitest";
import {
  type CommandName,
  type CommandRuns,
  frequentCommands,
  parseCommandRuns,
  ranCommand,
} from "./index.ts";

/** What is kept once `commands` ran, in this order. */
const runsOf = (...commands: readonly CommandName[]): CommandRuns =>
  commands.reduce<CommandRuns>(ranCommand, []);

describe("frequentCommands", () => {
  test("is none before any ran", () => {
    expect(frequentCommands([])).toEqual([]);
  });

  test("has those run more often first, each once", () => {
    expect(frequentCommands(runsOf("print", "settings", "settings", "week"))[0]).toBe("settings");
    expect(frequentCommands(runsOf("settings", "settings", "print"))).toEqual([
      "settings",
      "print",
    ]);
  });

  test("has the one run last first, of those run as often", () => {
    expect(frequentCommands(runsOf("print", "settings", "week"))).toEqual([
      "week",
      "settings",
      "print",
    ]);
    expect(frequentCommands(runsOf("print", "settings", "settings", "print"))).toEqual([
      "print",
      "settings",
    ]);
  });

  test("counts only the last 50 runs", () => {
    const often = Array.from({ length: 30 }, (): CommandName => "print");
    const since = Array.from({ length: 29 }, (): CommandName => "settings");
    // 79 in all: 21 of 列印… are among the last 50.
    expect(frequentCommands(runsOf(...often, ...since))).toEqual(["settings", "print"]);
    const fifty = Array.from({ length: 50 }, (): CommandName => "week");
    expect(frequentCommands(runsOf(...often, ...fifty))).toEqual(["week"]);
  });
});

describe("parseCommandRuns", () => {
  test("reads back what was stored", () => {
    const runs = runsOf("print", "settings", "print");
    expect(parseCommandRuns(JSON.parse(JSON.stringify(runs)))).toEqual(runs);
  });

  test("leaves out what is no command's name", () => {
    expect(parseCommandRuns(["print", "gone", 3, null, "toString", "week"])).toEqual([
      "print",
      "week",
    ]);
  });

  test.each([undefined, null, "print", { print: 3 }, 4])("is none for %j", (stored) => {
    expect(parseCommandRuns(stored)).toEqual([]);
  });
});
