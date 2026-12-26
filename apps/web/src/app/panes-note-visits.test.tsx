// A note left and come back to, links in a pane (窗格) not in use, and a note
// deleted or its day's place changed while another pane writes: nothing typed
// is lost, and a note is open once.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerVault } from "../adapters/kushi-server-vault.ts";
import { copyMark } from "./vault/file-names.ts";
import { inChromium } from "../editor/view/testing.ts";
import {
  clickAtEnd,
  clickBeside,
  lineIn,
  linesIn,
  panes,
  shown,
  splitRight,
  treeRow,
  withGates,
} from "./panes-testing.ts";
import { deleteEntry } from "./delete-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import {
  addressOf,
  emulateTouchScreen,
  renderApp,
  showFileTreeIn,
  touchTap,
  unmountApps,
} from "./testing.tsx";

beforeEach(() => showFileTreeIn("筆記庫"));
afterEach(unmountApps);

const open = async (files: Readonly<Record<string, string>>, path = "/n/甲.md") => {
  const vault = createMemoryVault({ name: "筆記庫", files });
  const gates = withGates(vault);
  const app = await openAppOn(gates.gated, path);
  return { ...app, ...gates, vault };
};
const copiesIn = async (vault: Awaited<ReturnType<typeof open>>["vault"]) =>
  JSON.stringify(await vault.listTree()).match(/衝突/gu)?.length ?? 0;
/** Waits for what must not come. */
const forAWhile = () => new Promise((resolve) => setTimeout(resolve, 60));

describe("back to a note before the one between was read", () => {
  const FILES = { "甲.md": "一", "乙.md": "乙" };

  test("shows what was saved, not what the visit before had read", async () => {
    const { vault, clock, hold, release, held } = await open(FILES);
    await expect.poll(() => linesIn(0)).toEqual(["一"]);
    await clickAtEnd(0, 0);
    await userEvent.keyboard("二三");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("一二三");
    hold("readNote");
    await userEvent.click(treeRow("乙"));
    await expect.poll(() => held("readNote")).toBeGreaterThan(0);
    await userEvent.click(treeRow("甲"));
    await expect.poll(shown).toEqual(["「甲」"]);
    release("readNote");
    await expect.poll(() => linesIn(0)).toEqual(["一二三"]);
    await clickAtEnd(0, 0);
    await userEvent.keyboard("四");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("一二三四");
    expect(await copiesIn(vault)).toBe(0);
  });

  test("while it is still being written, waits for that", async () => {
    const { vault, clock, hold, release, held } = await open(FILES);
    await clickAtEnd(0, 0);
    hold("writeNote");
    await userEvent.keyboard("二三");
    await userEvent.click(treeRow("乙"));
    await expect.poll(() => held("writeNote")).toBe(1);
    await userEvent.click(treeRow("甲"));
    await expect.poll(shown).toEqual(["「甲」"]);
    await forAWhile();
    expect(linesIn(0)).not.toEqual(["一"]);
    release("writeNote");
    await expect.poll(() => linesIn(0)).toEqual(["一二三"]);
    await clickAtEnd(0, 0);
    await userEvent.keyboard("四");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("一二三四");
    expect(await copiesIn(vault)).toBe(0);
  });

  test("with another pane on it, goes on with what that one has", async () => {
    const { vault, clock, hold, release, held } = await open(FILES);
    await splitRight();
    await clickAtEnd(1, 0);
    await userEvent.keyboard("二三");
    clock.advance(1000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("一二三");
    await userEvent.keyboard("四");
    hold("readNote");
    hold("writeNote");
    await userEvent.click(treeRow("乙"));
    await expect.poll(() => held("writeNote")).toBe(1);
    await userEvent.click(treeRow("甲"));
    await expect.poll(() => linesIn(1)).toEqual(["一二三四"]);
    release("writeNote");
    release("readNote");
    await clickAtEnd(1, 0);
    await userEvent.keyboard("五");
    expect(linesIn(0)).toEqual(["一二三四五"]);
    clock.advance(2000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("一二三四五");
    expect(await copiesIn(vault)).toBe(0);
  });
});

describe("a link, in a pane not in use, to the note the pane in use shows", () => {
  /** 乙, with a link to 甲, in the left pane, and 甲, in use, in the right one. */
  const linked = async () => {
    const app = await open({ "甲.md": "甲的", "乙.md": "見[[甲]]吧" }, "/n/乙.md");
    await expect.poll(() => linesIn(0)).toEqual(["見[[甲]]吧"]);
    await clickBeside(treeRow("甲"));
    await expect.poll(shown).toEqual(["乙", "「甲」"]);
    await expect.poll(() => addressOf(app.router)).toBe("/n/甲.md");
    return app;
  };
  const link = () => lineIn(0, 0).querySelector<HTMLElement>(".kushi-link") ?? panic("no link");
  const opensAndGoesBack = async ({ router }: Awaited<ReturnType<typeof linked>>) => {
    await expect.poll(shown).toEqual(["「甲」", "甲"]);
    await expect.poll(() => linesIn(0)).toEqual(["甲的"]);
    router.history.back();
    await expect.poll(shown).toEqual(["「乙」", "甲"]);
    await expect.poll(() => addressOf(router)).toBe("/n/乙.md");
    router.history.forward();
  };

  test("opens it there by the mouse, and back returns to what was there", async () => {
    const app = await linked();
    await userEvent.click(link(), { modifiers: ["ControlOrMeta"] });
    await opensAndGoesBack(app);
    await expect.poll(shown).toEqual(["「甲」", "甲"]);
  });

  test.runIf(inChromium)("and by a tap", async () => {
    await emulateTouchScreen();
    const app = await linked();
    const { left, top, width, height } = link().getBoundingClientRect();
    await touchTap({ x: left + width / 2, y: top + height / 2 });
    await opensAndGoesBack(app);
    await expect.poll(shown).toEqual(["「甲」", "甲"]);
  });
});

describe.runIf(inChromium)("a word composed in another pane while its note is deleted", () => {
  const compose = (text: string) =>
    cdp().send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  /** 甲 in both panes, its delete on the way, and a word composed in the right one. */
  const deletingWhileComposing = async () => {
    const app = await open({ "甲.md": "一" });
    await splitRight();
    app.hold("moveFile");
    await deleteEntry("甲");
    await expect.poll(() => app.held("moveFile")).toBe(1);
    await clickAtEnd(1, 0);
    await compose("ㄗˋ");
    app.release("moveFile");
    await expect.poll(() => app.vault.textOf("甲.md")).toBeUndefined();
    await forAWhile();
    expect(linesIn(1)).toEqual(["一ㄗˋ"]);
    return app;
  };

  test("stays, to be put back", async () => {
    const { vault, clock } = await deletingWhileComposing();
    await cdp().send("Input.insertText", { text: "字" });
    await expect.poll(() => linesIn(0)).toEqual(["一字"]);
    clock.advance(2000);
    await userEvent.click(page.getByRole("button", { name: "存回原處" }));
    await expect.poll(() => vault.textOf("甲.md")).toBe("一字");
  });

  test("given up, the note goes from both panes", async () => {
    const { vault, clock } = await deletingWhileComposing();
    await compose("");
    await expect.poll(() => document.querySelectorAll(".kushi-editor-text").length).toBe(0);
    clock.advance(2000);
    await forAWhile();
    expect(vault.textOf("甲.md")).toBeUndefined();
    expect(panes()).toHaveLength(2);
  });
});

describe("the notice that a note is over the size limit goes to it", () => {
  const limits = { attachment: 1_000, note: 30, unhashedUpload: 1_000 };
  /** 甲, over the limit, in a pane and 乙 in one on its right. */
  const overLimit = async () => {
    const server = createMemoryServerVault(
      { files: { "甲.md": "甲", "乙.md": "乙", "丙.md": "丙" } },
      { limits },
    );
    const vault = kushiServerVault("筆記庫", server, { copyMark });
    const clock = createManualClock();
    await renderApp("/n/甲.md", fakeVaultSource({ start: { _tag: "Ready", vault } }), { clock });
    await expect.poll(() => linesIn(0)).toEqual(["甲"]);
    await clickAtEnd(0, 0);
    await userEvent.keyboard("一二三四五六七八九十百");
    clock.advance(1000);
    const link = page.getByRole("button", { name: "甲", exact: true });
    await expect.element(link).toBeInTheDocument();
    await clickBeside(treeRow("乙"));
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    return link;
  };

  test("in the pane that shows it", async () => {
    const link = await overLimit();
    await userEvent.click(link);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
  });

  test("once none does, in the pane in use", async () => {
    const link = await overLimit();
    await userEvent.click(lineIn(0, 0));
    await userEvent.click(treeRow("丙"));
    await clickAtEnd(1, 0);
    await expect.poll(shown).toEqual(["丙", "「乙」"]);
    await userEvent.click(link);
    await expect.poll(shown).toEqual(["丙", "「甲」"]);
    await expect.poll(() => linesIn(1)).toEqual(["甲一二三四五六七八九十百"]);
  });
});
