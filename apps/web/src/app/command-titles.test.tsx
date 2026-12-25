// What the command palette calls the commands, in every language: people
// find a command by it, so no two may share one.
import { describe, expect, test } from "vitest";
import { commandNames } from "@kushi/core/core/keyboard/index.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { commandTitle } from "./shell/command-title.ts";

describe("the commands' titles", () => {
  test.each(["en", "ja", "zh-Hant"] as const)("are all different in %s", async (language) => {
    await showIn(language);
    const titles = commandNames.map(commandTitle);
    expect(titles.filter((title, index) => titles.indexOf(title) !== index)).toEqual([]);
  });
});
