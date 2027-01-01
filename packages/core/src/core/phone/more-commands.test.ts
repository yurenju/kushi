import { describe, expect, test } from "vitest";
import { commandNames, type CommandName } from "../keyboard/index.ts";
import { moreCommands } from "./more-commands.ts";

/** What there is anywhere on a phone, in the registry's order. */
const ANYWHERE: readonly CommandName[] = [
  "quickSwitcher",
  "commandPalette",
  "newNote",
  "newTask",
  "today",
  "tasks",
  "week",
  "month",
  "browseFolders",
  "settings",
  "toggleTheme",
  "version",
  "print",
];

describe("更多", () => {
  test("has what is done to the note first, in groups, then where to go, then the others", () => {
    const there: CommandName[] = [
      ...ANYWHERE,
      "renameNote",
      "moveNote",
      "deleteNote",
      "foldAll",
      "repeatedWords",
    ];
    expect(moreCommands("note", there)).toEqual({
      ofPage: [["repeatedWords", "foldAll"], ["renameNote", "moveNote"], ["print"], ["deleteNote"]],
      goTo: ["tasks", "week", "month", "browseFolders", "settings"],
      others: ["commandPalette", "newNote", "newTask", "toggleTheme", "version"],
    });
  });

  test("leaves out what a button of the page does, and no other", () => {
    expect(moreCommands("list", ANYWHERE).others).toEqual([
      "commandPalette",
      "newTask",
      "toggleTheme",
      "version",
      "print",
    ]);
    expect(moreCommands("tasks", ANYWHERE).others).toContain("newNote");
    expect(moreCommands("tasks", ANYWHERE).others).not.toContain("newTask");
    expect(moreCommands("canvas", [...ANYWHERE, "findCard"]).others).not.toContain("findCard");
  });

  test("lists every command there is but those, whatever is registered", () => {
    const { ofPage, goTo, others } = moreCommands("note", commandNames);
    const listed = [...ofPage.flat(), ...goTo, ...others];
    expect(new Set(listed).size).toBe(listed.length);
    expect(commandNames.filter((command) => !listed.includes(command))).toEqual([
      "quickSwitcher",
      "today",
    ]);
  });
});
