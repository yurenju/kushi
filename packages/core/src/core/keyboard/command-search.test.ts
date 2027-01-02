import { describe, expect, test } from "vitest";
import { markedPieces } from "../links/index.ts";
import { type CommandName, findCommands } from "./index.ts";

const TITLES: Partial<Record<CommandName, string>> = {
  toggleSidebar: "開合側欄",
  quickSwitcher: "快速切換…",
  print: "列印…",
};

/** What the app calls each command here. */
const titleOf = (command: CommandName): string => TITLES[command] ?? command;

const titlesFound = (available: readonly CommandName[], query: string) =>
  findCommands(available, query, titleOf).map(({ command }) => titleOf(command));

describe("findCommands", () => {
  test("with nothing typed, lists the commands given, in the order of the registry", () => {
    expect(titlesFound(["print", "toggleSidebar", "quickSwitcher"], "")).toEqual([
      "開合側欄",
      "快速切換…",
      "列印…",
    ]);
  });

  test("lists only the commands given, the ones that can run now", () => {
    expect(titlesFound(["print"], "")).toEqual(["列印…"]);
  });

  test("finds a command by part of its title, a term at a time, whatever the width or case", () => {
    expect(titlesFound(["toggleSidebar", "quickSwitcher", "print"], "側欄")).toEqual(["開合側欄"]);
    expect(titlesFound(["toggleSidebar", "quickSwitcher", "print"], "開 欄")).toEqual(["開合側欄"]);
    expect(titlesFound(["toggleSidebar", "quickSwitcher", "print"], "列印…")).toEqual(["列印…"]);
    expect(titlesFound(["toggleSidebar", "quickSwitcher", "print"], "排版")).toEqual([]);
  });

  test("lists a title that starts with what was typed first, then shorter titles", () => {
    // 快速切換… holds 切換 in its middle; a command named 切換… would start with it.
    expect(titlesFound(["toggleSidebar", "quickSwitcher"], "合")).toEqual(["開合側欄"]);
    expect(titlesFound(["toggleSidebar", "quickSwitcher"], "開")).toEqual(["開合側欄"]);
    expect(titlesFound(["quickSwitcher", "toggleSidebar"], "換")).toEqual(["快速切換…"]);
  });

  test("marks the characters of the title that matched", () => {
    const [found] = findCommands(["toggleSidebar"], "側欄", titleOf);
    expect(markedPieces(titleOf("toggleSidebar"), found?.titleMatches ?? [])).toEqual([
      { text: "開合", matched: false },
      { text: "側欄", matched: true },
    ]);
  });

  describe("with commands run often", () => {
    const all = [
      "toggleSidebar",
      "quickSwitcher",
      "newNote",
      "today",
      "tasks",
      "week",
      "settings",
      "print",
    ] as const satisfies readonly CommandName[];
    const found = (query: string, frequent: readonly CommandName[], available = [...all]) =>
      findCommands(available, query, titleOf, frequent);
    const namesOf = (...given: Parameters<typeof found>) =>
      found(...given).map(({ command }) => command);
    /** The commands that start what is listed after the frequent ones. */
    const starting = (...given: Parameters<typeof found>) =>
      found(...given).flatMap(({ command, afterFrequent }) => (afterFrequent ? [command] : []));

    test("with nothing typed, lists them first, then the others in the order of the registry", () => {
      expect(namesOf("", ["print", "tasks"])).toEqual([
        "print",
        "tasks",
        "toggleSidebar",
        "quickSwitcher",
        "newNote",
        "today",
        "week",
        "settings",
      ]);
      expect(starting("", ["print", "tasks"])).toEqual(["toggleSidebar"]);
    });

    test("lists five of them first at most", () => {
      const frequent = ["print", "settings", "week", "tasks", "today", "newNote"] as const;
      expect(namesOf("", frequent)).toEqual([
        "print",
        "settings",
        "week",
        "tasks",
        "today",
        "toggleSidebar",
        "quickSwitcher",
        "newNote",
      ]);
      expect(starting("", frequent)).toEqual(["toggleSidebar"]);
    });

    test("one that cannot run now is left out, the next in its place", () => {
      const frequent = ["moveNote", "print", "settings", "week", "tasks", "today"] as const;
      expect(namesOf("", frequent).slice(0, 5)).toEqual([
        "print",
        "settings",
        "week",
        "tasks",
        "today",
      ]);
    });

    test("nothing starts after them where there are none, or no others", () => {
      expect(starting("", [])).toEqual([]);
      expect(starting("", ["moveNote"])).toEqual([]);
      expect(starting("", ["print", "week"], ["print", "week"])).toEqual([]);
    });

    test("typed, they come first of those that match as well, whatever their length", () => {
      const titles: Partial<Record<CommandName, string>> = {
        today: "note",
        week: "note of the week",
        month: "note of the month",
        print: "a note",
        tasks: "my notes",
      };
      const typed = (frequent: readonly CommandName[]) =>
        findCommands(
          ["today", "week", "month", "print", "tasks"],
          "note",
          (command) => titles[command] ?? command,
          frequent,
        );
      const names = (frequent: readonly CommandName[]) =>
        typed(frequent).map(({ command }) => command);
      expect(names([])).toEqual(["today", "week", "month", "print", "tasks"]);
      expect(names(["tasks", "month"])).toEqual(["month", "today", "week", "tasks", "print"]);
      expect(typed(["tasks", "month"]).some(({ afterFrequent }) => afterFrequent)).toBe(false);
    });

    test("typed, more than five of them count", () => {
      const frequent = ["today", "tasks", "week", "settings", "newNote", "print"] as const;
      // 列印… holds 印 in its middle, as 影印 does.
      const titleHere = (command: CommandName) =>
        command === "toggleSidebar" ? "影印" : titleOf(command);
      expect(findCommands(all, "印", titleHere, frequent).map(({ command }) => command)).toEqual([
        "print",
        "toggleSidebar",
      ]);
    });
  });
});
