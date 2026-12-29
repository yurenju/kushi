// The panes (窗格) as they were (ADR 0025): Kushi opened again, a window
// loaded again, an address opened by itself, and two windows on one vault.
import type { RouterHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { deleteEntry } from "./delete-testing.ts";
import {
  clickBeside,
  editorAt,
  editorIn,
  linesIn,
  panes,
  renameRow,
  shown,
  splitRight,
  treeRow,
  withGates,
} from "./panes-testing.ts";
import { forgetInWindow, forgetVaults } from "./storage/local-settings.ts";
import {
  addressOf,
  chooseInVaultMenu,
  renderApp,
  runInPalette,
  showFileTreeIn,
  showOnComputer,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";
import { SETTINGS, settings } from "./today-testing.ts";
import { frame } from "./typing-testing.ts";

beforeEach(() => showFileTreeIn("筆記庫", "另一個"));
afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const FILES = { "甲.md": "甲文", "乙.md": "乙文", "丙.md": "丙文", "丁.md": "丁文" };
const newVault = (name = "筆記庫") => createMemoryVault({ name, files: FILES });

const open = async (vault: MemoryVault, path = "/", history?: RouterHistory) => {
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  const clock = createManualClock(new Date(2026, 11, 23, 9, 0));
  const app = await renderApp(path, source, {
    clock,
    ...(history === undefined ? {} : { history }),
  });
  return { ...app, clock };
};

/** The window is closed, or loaded again: only what it kept is left of it. */
const leave = () => {
  window.dispatchEvent(new Event("pagehide"));
  unmountApps();
};
const reload = async (vault: MemoryVault, { router }: Awaited<ReturnType<typeof open>>) => {
  leave();
  return open(vault, "/", router.history);
};

/** Goes to another window: this one is as closed until `back` in it. */
const otherWindow = () => {
  leave();
  const kept = Object.entries(sessionStorage);
  sessionStorage.clear();
  return {
    back: () => {
      leave();
      sessionStorage.clear();
      for (const [key, value] of kept) {
        if (typeof value === "string") sessionStorage.setItem(key, value);
      }
    },
  };
};

const widths = () => panes().map((pane) => Math.round(pane.getBoundingClientRect().width));
const click = (name: string) => userEvent.click(treeRow(name));

/** 甲 and 乙 side by side, 甲 the wider and in use. */
const openTwo = async (vault = newVault()) => {
  const app = await open(vault, "/n/甲.md");
  await clickBeside(treeRow("乙"));
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  await userEvent.click(editorIn("甲"));
  const separator = page.getByRole("separator", { name: "窗格寬度" }).element();
  if (separator instanceof HTMLElement) separator.focus();
  for (const _ of [1, 2, 3]) await userEvent.keyboard("{ArrowRight}");
  await userEvent.click(editorIn("甲"));
  await expect.poll(shown).toEqual(["「甲」", "乙"]);
  return app;
};

describe("at /", () => {
  test("panes as wide as each other still are, and one more has them so again", async () => {
    const vault = newVault();
    await open(vault, "/n/甲.md");
    await clickBeside(treeRow("乙"));
    await expect.poll(widths).toEqual([520, 520]);
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    expect(widths()).toEqual([520, 520]);
    await clickBeside(treeRow("丙"));
    await expect.poll(widths).toEqual([347, 347, 347]);
  });

  test("Kushi begins with the panes there were: what each shows, their widths, the one in use", async () => {
    const vault = newVault();
    await openTwo(vault);
    const before = widths();
    expect(before[0]).toBeGreaterThan((before[1] ?? 0) + 10);
    otherWindow();
    const { router } = await open(vault);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    expect(widths()).toEqual(before);
    await expect.poll(() => [linesIn(0), linesIn(1)]).toEqual([["甲文"], ["乙文"]]);
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
    expect(router.history.length).toBe(1);
  });

  test("the pages that are no files are there again too", async () => {
    const vault = newVault();
    await open(vault, "/n/甲.md");
    await splitRight();
    await runInPalette("設定");
    await expect.poll(shown).toEqual(["甲", "「設定」"]);
    await userEvent.click(editorIn("甲"));
    await userEvent.click(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(shown).toEqual(["「任務」", "設定"]);
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["「任務」", "設定"]);
    await expect.element(page.getByRole("heading", { level: 1, name: "設定" })).toBeVisible();
  });

  test("a phone begins with its list, and leaves what a computer has as it was", async () => {
    const vault = newVault();
    await openTwo(vault);
    const other = otherWindow();
    await showOnPhone();
    await open(vault);
    const row = page.getByRole("link", { name: /^丙 / });
    await expect.element(row).toBeVisible();
    await userEvent.click(row);
    await expect.poll(shown).toEqual(["「丙」"]);
    other.back();
    sessionStorage.clear();
    await showOnComputer();
    await open(vault);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
  });

  test("a file gone meanwhile says so in its pane; the others are there", async () => {
    const vault = newVault();
    await openTwo(vault);
    otherWindow();
    vault.deleteOutside("甲.md");
    await open(vault);
    await expect.element(page.getByText("找不到筆記")).toBeVisible();
    await expect.poll(() => linesIn(1)).toEqual(["乙文"]);
    expect(panes()).toHaveLength(2);
  });

  test("a week is there again; where the task page showed 一週 before, it is the week of today", async () => {
    const vault = newVault();
    await open(vault, "/n/甲.md");
    await splitRight();
    await userEvent.click(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(shown).toEqual(["甲", "「任務」"]);
    const range = () => document.querySelector(".week-range")?.textContent;
    otherWindow();
    const key = "kushi-panes:筆記庫";
    const kept = localStorage.getItem(key) ?? "";
    const before = kept.replace('\\"tasks\\"', '\\"tasks\\",\\"params\\":{\\"view\\":\\"week\\"}');
    expect(before).not.toBe(kept);
    localStorage.setItem(key, before);
    const { router } = await open(vault);
    await expect.poll(shown).toEqual(["甲", "「一週」"]);
    await expect.poll(range).toBe("12/20 – 12/26");
    expect(addressOf(router)).toBe("/week/2026-12-23");
    expect(router.history.length).toBe(1);
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["甲", "「一週」"]);
    await expect.poll(range).toBe("12/27 – 1/2");
  });

  test("a month is there again, with the day chosen in it", async () => {
    const vault = newVault();
    await open(vault, "/n/甲.md");
    await splitRight();
    const inMonth = () =>
      page.getByRole("group", { name: "顯示方式" }).getByRole("button", { name: "月" });
    await userEvent.click(page.getByRole("link", { name: /^今天/ }).first());
    await userEvent.click(inMonth());
    const chosen = () => page.getByRole("button", { name: /12 月 25 日/u });
    await userEvent.click(chosen());
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["甲", "「一個月」"]);
    await expect.element(chosen()).toHaveAttribute("aria-pressed", "true");
  });

  test.each([
    ["damaged", "{"],
    ["another version's", JSON.stringify({ version: 99, layout: "{}" })],
  ])("what is kept being %s, there is nothing chosen", async (_, text) => {
    localStorage.setItem("kushi-panes:筆記庫", text);
    sessionStorage.setItem("kushi-panes:筆記庫", text);
    await open(newVault());
    await expect.element(page.getByText("從左邊選一篇筆記。")).toBeVisible();
    await click("甲");
    await expect.poll(() => linesIn(0)).toEqual(["甲文"]);
  });

  test("with storage refused Kushi opens, and panes are divided as ever", async () => {
    for (const method of ["getItem", "setItem", "removeItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        // oxlint-disable-next-line kushi/no-throw -- simulates blocked site data
        throw new DOMException("blocked", "SecurityError");
      });
    }
    const vault = newVault();
    await open(vault, "/n/甲.md");
    await splitRight();
    expect(shown()).toEqual(["甲", "「甲」"]);
    leave();
    await open(vault);
    await expect.element(page.getByText("從左邊選一篇筆記。")).toBeVisible();
  });
});

describe("a window loaded again", () => {
  test("has its own panes again, and goes back and forward in them", async () => {
    const vault = newVault();
    const app = await openTwo(vault);
    await click("丙");
    await expect.poll(shown).toEqual(["「丙」", "乙"]);
    const before = widths();
    const { router } = await reload(vault, app);
    await expect.poll(shown).toEqual(["「丙」", "乙"]);
    expect(widths()).toEqual(before);
    router.history.back();
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    router.history.forward();
    await expect.poll(shown).toEqual(["「丙」", "乙"]);
  });

  test("in which another pane was used after one opened something, back and forward go over that", async () => {
    const vault = newVault();
    const app = await openTwo(vault);
    await click("丙");
    await expect.poll(shown).toEqual(["「丙」", "乙"]);
    await userEvent.click(editorIn("乙"));
    await expect.poll(() => addressOf(app.router)).toBe("/n/乙.md");
    const { router } = await reload(vault, app);
    await expect.poll(shown).toEqual(["丙", "「乙」"]);
    router.history.back();
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    router.history.forward();
    await expect.poll(shown).toEqual(["「丙」", "乙"]);
  });

  test("at an address other than what was kept, that is in the pane it is of", async () => {
    const vault = newVault();
    const app = await openTwo(vault);
    leave();
    const { history } = app.router;
    const { state } = history.location;
    history.replace("/n/丁.md", state);
    await open(vault, "/", history);
    await expect.poll(shown).toEqual(["「丁」", "乙"]);
  });

  test("at the address 一週 had before, the other panes are there too", async () => {
    const vault = newVault();
    const app = await openTwo(vault);
    leave();
    const { history } = app.router;
    history.replace("/tasks?view=week", history.location.state);
    const { router } = await open(vault, "/", history);
    await expect.poll(shown).toEqual(["「一週」", "乙"]);
    expect(addressOf(router)).toBe("/week/2026-12-23");
  });

  test("two windows each have their own, and the last one changed is what Kushi begins with", async () => {
    const vault = newVault();
    const first = await openTwo(vault);
    const other = otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await click("丁");
    await expect.poll(shown).toEqual(["「丁」", "乙"]);
    other.back();
    await open(vault, "/", first.router.history);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["「丁」", "乙"]);
  });
});

describe("an address opened by itself", () => {
  test("shows only that, and leaves what is kept until the panes are changed there", async () => {
    const vault = newVault();
    await openTwo(vault);
    otherWindow();
    const direct = await open(vault, "/n/丙.md");
    await expect.poll(shown).toEqual(["「丙」"]);
    await expect.poll(() => linesIn(0)).toEqual(["丙文"]);
    await reload(vault, direct);
    await expect.poll(shown).toEqual(["「丙」"]);
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);

    otherWindow();
    await open(vault, "/n/丙.md");
    await clickBeside(treeRow("丁"));
    await expect.poll(shown).toEqual(["丙", "「丁」"]);
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["丙", "「丁」"]);
  });

  test("renamed, it is still alone as the window is loaded again", async () => {
    const vault = newVault();
    await openTwo(vault);
    leave();
    const direct = await open(vault, "/n/丙.md");
    await renameRow("丙", "丙二.md");
    await expect.poll(shown).toEqual(["「丙二」"]);
    await expect.poll(() => addressOf(direct.router)).toBe("/n/丙二.md");
    await reload(vault, direct);
    await expect.poll(() => linesIn(0)).toEqual(["丙文"]);
    expect(shown()).toEqual(["「丙二」"]);
  });

  test("a day, its note by now, is still alone as the window is loaded again", async () => {
    const vault = newVault();
    vault.writeOutside(SETTINGS, settings());
    vault.writeOutside("日記/2026-12-22.md", "昨天的");
    await openTwo(vault);
    leave();
    const direct = await open(vault, "/day/2026-12-23");
    await expect.poll(() => linesIn(0)).toEqual([""]);
    await userEvent.click(editorAt(0));
    await userEvent.keyboard("寫");
    direct.clock.advance(1000);
    await expect.poll(() => addressOf(direct.router)).toMatch(/^\/n\/.*2026-12-23\.md$/u);
    await reload(vault, direct);
    await expect.poll(() => linesIn(0)).toEqual(["寫"]);
    expect(shown()).toEqual(["「2026-12-23」"]);
  });

  test("in a window that had its own panes, back leads to those, files renamed meanwhile where they are now", async () => {
    const vault = newVault();
    const app = await openTwo(vault);
    const { history } = app.router;
    leave();
    await open(vault, "/n/丙.md");
    await expect.poll(shown).toEqual(["「丙」"]);
    await renameRow("乙", "乙二.md");
    await expect.element(treeRow("乙二")).toBeVisible();
    leave();
    await open(vault, "/", history);
    await expect.poll(shown).toEqual(["「甲」", "乙二"]);
    await expect.poll(() => linesIn(1)).toEqual(["乙文"]);
  });
});

describe("files renamed and deleted", () => {
  test("in another window, what is kept follows", async () => {
    const vault = newVault();
    await openTwo(vault);
    otherWindow();
    await open(vault, "/n/丙.md");
    await renameRow("乙", "乙二.md");
    await expect.element(treeRow("乙二")).toBeVisible();
    await deleteEntry("甲");
    await expect.poll(() => treeRow("甲").query()).toBeNull();
    otherWindow();
    await open(vault);
    await expect.poll(() => shown().at(1)).toBe("乙二");
    await expect.element(page.getByText("從左邊選一篇筆記。")).toBeVisible();
    expect(panes()).toHaveLength(2);
  });

  test("where they are open, they are as they were left there", async () => {
    const vault = newVault();
    await openTwo(vault);
    await renameRow("甲", "甲二.md");
    await expect.poll(shown).toEqual(["「甲二」", "乙"]);
    otherWindow();
    await open(vault);
    await expect.poll(shown).toEqual(["「甲二」", "乙"]);
    await expect.poll(() => linesIn(0)).toEqual(["甲文"]);
  });
});

describe("vaults", () => {
  test("each have their own panes, also when switched between", async () => {
    const one = newVault();
    const two = newVault("另一個");
    const folderOf = (vault: MemoryVault) => ({
      name: vault.name,
      open: () => ({ _tag: "Resumed" as const, vault }),
    });
    const source = fakeVaultSource({
      start: { _tag: "Ready", vault: one },
      folders: [folderOf(one), folderOf(two)],
    });
    await renderApp("/n/甲.md", source, { clock: createManualClock() });
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    const goTo = async (name: string) => {
      await chooseInVaultMenu("切換筆記庫…");
      await userEvent.click(page.getByRole("button", { name: new RegExp(`^${name}`, "u") }));
    };
    await goTo("另一個");
    await expect.element(page.getByText("從左邊選一篇筆記。")).toBeVisible();
    await click("丁");
    await expect.poll(shown).toEqual(["「丁」"]);
    await goTo("筆記庫");
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await goTo("另一個");
    await expect.poll(shown).toEqual(["「丁」"]);
  });

  test("forgotten on signing out, nothing of them comes back as the window goes", async () => {
    const vault = newVault();
    await openTwo(vault);
    forgetVaults(["另一個"]);
    leave();
    const left = [...Object.keys(localStorage), ...Object.keys(sessionStorage)];
    expect(left.filter((key) => key.includes("筆記庫"))).toEqual([]);
  });

  test("forgotten in another window, this one forgets its own as it is loaded again", async () => {
    const vault = newVault();
    await openTwo(vault);
    const other = otherWindow();
    forgetVaults([]);
    other.back();
    expect(sessionStorage).toHaveLength(1);
    forgetInWindow();
    expect(sessionStorage).toHaveLength(0);
  });

  test("a folder on this computer keeps its own, its canvases' places too", () => {
    const keys = ["kushi-panes:筆記庫", "kushi-canvas-place:筆記庫:圖/板.canvas"];
    for (const key of [...keys, "kushi-panes:另一個"]) localStorage.setItem(key, "{}");
    forgetVaults(["筆記庫"]);
    expect(
      Object.keys(localStorage)
        .filter((key) => /panes|canvas/u.test(key))
        .toSorted(),
    ).toEqual(keys.toSorted());
  });
});

describe("starting", () => {
  test("the note in use is read and shown first; nothing of the others is asked for before", async () => {
    const vault = newVault();
    await openTwo(vault);
    otherWindow();
    const gates = withGates(vault);
    const read: string[] = [];
    const counted: MemoryVault = {
      ...gates.gated,
      readNote: (path, ...rest) => {
        read.push(path);
        return gates.gated.readNote(path, ...rest);
      },
    };
    gates.hold("readNote");
    const opened = open(counted);
    await expect.poll(() => gates.held("readNote")).toBeGreaterThan(0);
    await frame();
    expect(new Set(read.filter((path) => path in FILES))).toEqual(new Set(["甲.md"]));
    gates.release("readNote");
    await opened;
    await expect.poll(() => linesIn(0)).toEqual(["甲文"]);
    await expect.poll(() => linesIn(1)).toEqual(["乙文"]);
  });

  test("a note that takes long does not keep the others for ever", async () => {
    const vault = newVault();
    await openTwo(vault);
    otherWindow();
    const slow: MemoryVault = {
      ...vault,
      readNote: (path) => (path === "甲.md" ? new Promise(() => undefined) : vault.readNote(path)),
    };
    const { clock } = await open(slow);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    clock.advance(999);
    await frame();
    expect(linesIn(1)).toEqual([]);
    clock.advance(1);
    await expect.poll(() => linesIn(1)).toEqual(["乙文"]);
  });
});
