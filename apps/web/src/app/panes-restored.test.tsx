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
  return renderApp(path, source, { clock, ...(history === undefined ? {} : { history }) });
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

  test("in a window that had its own panes, back leads to those", async () => {
    const vault = newVault();
    const app = await openTwo(vault);
    const { history } = app.router;
    leave();
    await open(vault, "/n/丙.md");
    await expect.poll(shown).toEqual(["「丙」"]);
    leave();
    await open(vault, "/", history);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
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
    await new Promise((resolve) => setTimeout(resolve, 100));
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
    await open(slow);
    await expect.poll(() => linesIn(1), { timeout: 3000 }).toEqual(["乙文"]);
  });
});
