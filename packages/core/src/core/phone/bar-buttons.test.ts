import { describe, expect, test } from "vitest";
import { barButtons } from "./bar-buttons.ts";
import type { PhonePage } from "./phone-page.ts";

describe("the buttons at the bottom of a phone", () => {
  test.each<[PhonePage, string]>([
    ["list", "today tasks search newNote more"],
    ["folder", "today tasks search newNote more"],
    ["tasks", "today tasks search newTask more"],
    ["week", "today tasks search newTask more"],
    ["month", "today tasks search newTask more"],
    ["note", "today outline search more"],
    ["mainNote", "today outline search more"],
    ["day", "today tasks search more"],
    ["task", "today tasks search more"],
    ["canvas", "today findCard search more"],
    ["other", "today tasks search more"],
  ])("of the page %s are %s", (page, buttons) => {
    expect(barButtons(page, false).join(" ")).toBe(buttons);
  });

  test.each<[PhonePage, string]>([
    ["note", "today outline search edit more"],
    ["mainNote", "today outline search edit more"],
    ["day", "today tasks search edit more"],
    ["task", "today tasks search edit more"],
    ["list", "today tasks search newNote more"],
    ["canvas", "today findCard search more"],
  ])("of the page %s, where a text is read first, are %s", (page, buttons) => {
    expect(barButtons(page, true).join(" ")).toBe(buttons);
  });
});
