// The template (範本) new daily notes start from.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import { addressOf, asksToConfirmLeaving, comeBack, unmountApps } from "./testing.tsx";
import {
  DAY,
  diary,
  editorText,
  entry,
  filesOf,
  hint,
  NOTE,
  notices,
  ready,
  SETTINGS,
  settings,
  typeOn,
} from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

const TEMPLATE = "範本/每日.md";
const TEXT = "## {{date}} 筆記\n\n- [ ] 記帳\n- [ ] {{time}} 看信\n";
/** What the note of 2026-12-23 starts with. */
const START = TEXT.replace("{{date}}", "2026-12-23");
const withTemplate = (daily: Readonly<Record<string, unknown>> = {}) =>
  settings({ folder: "日記", template: TEMPLATE, ...daily });
const templated = (files: Readonly<Record<string, string>> = {}) =>
  diary({ [TEMPLATE]: TEXT, [SETTINGS]: withTemplate(), ...files });

/** The lines of the editor, as the screen has them. */
const lines = () =>
  Array.from(document.querySelectorAll(".kushi-editor-text .kushi-line"), (line) =>
    line.textContent.replace(/^- \[[ x]\] /, ""),
  );
const startShown = (day = "2026-12-23") =>
  expect.poll(() => lines().join("\n")).toContain(`${day} 筆記`);
/** Presses the box of the task `text` of the note. */
const pressBoxOf = async (text: string) => {
  const line =
    Array.from(document.querySelectorAll<HTMLElement>(".kushi-editor-text .kushi-line")).find(
      (each) => each.textContent.includes(text),
    ) ?? panic("no such line");
  const mark = line.querySelector(".kushi-task-mark") ?? panic("no box in the line");
  const drawn = getComputedStyle(mark, "::before");
  const { right, top, height } = mark.getBoundingClientRect();
  await mouse.click(
    right - parseFloat(drawn.right) - parseFloat(drawn.width) / 2,
    top + height / 2,
  );
};
const noNoteIn = async (vault: MemoryVault) =>
  expect((await filesOf(vault)).filter((path) => path.includes("12-23"))).toEqual([]);

describe("a day with no note", () => {
  test("shows the template, with its date; only looked at, or changed back, no file is made", async () => {
    const { vault, clock, router } = await openAppOn(templated(), DAY);
    await ready();
    await startShown();
    expect(lines().join("\n")).toContain("{{time}} 看信");
    await userEvent.keyboard("a{Backspace}");
    clock.advance(5000);
    await expect.poll(asksToConfirmLeaving).toBe(false);
    await router.navigate({ to: "/day/$day", params: { day: "2026-12-24" } });
    await startShown("2026-12-24");
    await router.navigate({ to: "/tasks" });
    await expect.element(page.getByRole("heading", { name: "任務", level: 1 })).toBeVisible();
    await noNoteIn(vault);
    expect(await filesOf(vault)).not.toContain("日記/2026-12-24.md");
    expect(vault.textOf(TEMPLATE)).toBe(TEXT);
    expect(notices()).toBe("");
  });

  test("typed in, is made with all of it", async () => {
    const { vault, clock, router } = await openAppOn(templated(), DAY);
    await ready();
    await startShown();
    await userEvent.keyboard("{Control>}{End}{/Control}");
    await typeOn("早安");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe(`${START}早安`);
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
  });

  test("a box of it ticked, is made with all of it", async () => {
    const { vault, clock } = await openAppOn(templated(), DAY);
    await ready();
    await startShown();
    await pressBoxOf("記帳");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe(START.replace("[ ] 記帳", "[x] 記帳"));
  });

  test("all of it deleted, is made blank: that is not what it started with", async () => {
    const { vault, clock } = await openAppOn(templated(), DAY);
    await ready();
    await startShown();
    await userEvent.keyboard("{Control>}a{/Control}{Backspace}");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("");
  });

  test("left before it was saved, or not saved, has what was written, once", async () => {
    const { vault, clock, router } = await openAppOn(templated(), DAY);
    await ready();
    await startShown();
    vault.failWrites(true);
    await typeOn("別弄丟");
    clock.advance(1000);
    await expect.poll(notices).toContain("「2026-12-23」沒有存進去。");
    await router.navigate({ to: "/tasks" });
    await userEvent.click(entry());
    await expect.poll(() => lines().join("\n")).toContain("別弄丟");
    vault.failWrites(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.poll(() => vault.textOf(NOTE)).toBe(`別弄丟${START}`);
  });

  test("made elsewhere while nothing was written here, shows that", async () => {
    const { vault, router } = await openAppOn(templated(), DAY);
    await ready();
    await startShown();
    vault.writeOutside(NOTE, "別的程式寫的\n");
    comeBack();
    await expect.poll(editorText).toBe("別的程式寫的");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
  });
});

test("the template edited and left before it was saved, a day starts with what was written", async () => {
  const { vault, router } = await openAppOn(templated(), `/n/${encodeURI(TEMPLATE)}`);
  await startShown("{{date}}");
  await userEvent.click(
    document.querySelector(".kushi-editor-text .kushi-line") ?? panic("no editor"),
  );
  await userEvent.keyboard("{Control>}{Home}{/Control}");
  const { writeNote } = vault;
  // Slow enough for the template to be read meanwhile.
  Object.assign(vault, {
    writeNote: async (...args: Parameters<typeof writeNote>) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return writeNote(...args);
    },
  });
  await typeOn("新的 ");
  expect(lines()[0]).toContain("新的");
  await router.navigate({ to: "/day/$day", params: { day: "2026-12-23" } });
  await expect.element(hint()).toBeVisible();
  await startShown();
  expect(lines()[0]).toContain("新的");
});

test("what was written before the template changed, taken back, makes no file", async () => {
  const { vault, clock, router } = await openAppOn(templated(), DAY);
  await ready();
  await startShown();
  vault.failWrites(true);
  await typeOn("一");
  clock.advance(1000);
  await expect.poll(notices).toContain("沒有存進去。");
  await router.navigate({ to: "/tasks" });
  vault.writeOutside(TEMPLATE, "換了\n");
  comeBack();
  await userEvent.click(entry());
  await expect.poll(() => lines().join("\n")).toContain("一");
  vault.failWrites(false);
  await expect.poll(() => document.activeElement?.className).toContain("kushi-editor-text");
  await userEvent.keyboard("{Control>}{Home}{/Control}{Delete}");
  clock.advance(1000);
  // Nothing written any more, it starts from the template there is now.
  await expect.poll(editorText).toBe("換了");
  await noNoteIn(vault);
});

test("the template changed: a day with nothing written has the new one, a note made stays as it is", async () => {
  const { vault, clock, router } = await openAppOn(templated(), DAY);
  await ready();
  await startShown();
  await typeOn("早安 ");
  clock.advance(1000);
  await expect.poll(() => vault.textOf(NOTE)).toBe(`早安 ${START}`);
  await router.navigate({ to: "/day/$day", params: { day: "2026-12-24" } });
  await startShown("2026-12-24");
  vault.writeOutside(TEMPLATE, "換了 {{date}}\n");
  comeBack();
  await expect.poll(editorText).toBe("換了 2026-12-24");
  expect(vault.textOf(NOTE)).toBe(`早安 ${START}`);
});

test("read slowly, it does not take the focus from where the person went meanwhile", async () => {
  const vault = templated();
  const { readNote } = vault;
  const { promise: slow, resolve: goOn } = Promise.withResolvers<undefined>();
  Object.assign(vault, {
    readNote: async (path: string) => {
      if (path === TEMPLATE) await slow;
      return readNote(notePath(path));
    },
  });
  await openAppOn(vault, DAY);
  await expect.element(hint()).toBeVisible();
  const task = page.getByRole("checkbox", { name: "訂旅館" });
  await userEvent.click(task);
  await expect.element(task).toHaveFocus();
  goOn(undefined);
  await startShown();
  await expect.element(task).toHaveFocus();
});

describe("a template that is not there to read", () => {
  test("starts the note blank and says so, until the page is left", async () => {
    const vault = diary({ [SETTINGS]: withTemplate() });
    const { clock, router } = await openAppOn(vault, DAY);
    await ready();
    expect(editorText()).toBe("");
    await expect.poll(notices).toContain("找不到範本「範本/每日」，這篇從空白開始。");
    await typeOn("照樣寫");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("照樣寫");
    await router.navigate({ to: "/tasks" });
    await expect.poll(notices).toBe("");
  });

  test("starts from it once it can be read again", async () => {
    const vault = templated({ [SETTINGS]: withTemplate() });
    const { readNote } = vault;
    let fails = true;
    Object.assign(vault, {
      readNote: async (path: string) =>
        fails && path === TEMPLATE
          ? { _tag: "Err", error: { _tag: "VaultAccessFailed", cause: undefined } }
          : readNote(notePath(path)),
    });
    await openAppOn(vault, DAY);
    await ready();
    await expect.poll(notices).toContain("讀不到範本「範本/每日」，這篇從空白開始。");
    fails = false;
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await startShown();
    await expect.poll(notices).toBe("");
  });
});

test("a note made elsewhere is not said to have started blank", async () => {
  const vault = diary({ [SETTINGS]: withTemplate() });
  await openAppOn(vault, DAY);
  await ready();
  await expect.poll(notices).toContain("找不到範本");
  vault.writeOutside(NOTE, "別的程式寫的\n");
  comeBack();
  await expect.poll(editorText).toBe("別的程式寫的");
  await expect.poll(notices).toBe("");
});

describe("on a Kushi server", () => {
  const FILES = { [SETTINGS]: withTemplate(), [TEMPLATE]: TEXT, "日記/2026-12-22.md": "昨天的\n" };
  const at = new Date(2026, 11, 23, 9, 0);

  test("the template is there offline, on a device that never opened it, as it was last changed", async () => {
    const app = await openWithPhone(FILES, "/", at);
    await expect.poll(() => app.cache.readNote(notePath(TEMPLATE))).toBeDefined();
    await app.changeThere(notePath(TEMPLATE), () => "換了 {{date}}\n");
    await expect
      .poll(async () => (await app.cache.readNote(notePath(TEMPLATE)))?.text)
      .toBe("換了 {{date}}\n");
    app.goOffline();
    await app.router.navigate({ to: "/day/$day", params: { day: "2026-12-23" } });
    await ready();
    await expect.poll(editorText).toBe("換了 2026-12-23");
    expect(notices()).toBe("");
  });

  test("the day started offline on two devices: both are kept", async () => {
    const app = await openWithPhone(FILES, DAY, at);
    await ready();
    await startShown();
    app.goOffline();
    await typeOn("這台寫的 ");
    app.clock.advance(1000);
    await expect.poll(() => addressOf(app.router)).toBe(`/n/${NOTE}`);
    await app.changeThere(notePath(NOTE), () => `${START}手機寫的\n`);
    app.comeBack();
    await expect
      .poll(async () => (await app.filesOnServer()).filter((path) => path.includes("12-23")), {
        timeout: 5000,
      })
      .toHaveLength(2);
    const texts = await Promise.all(
      (await app.filesOnServer())
        .filter((path) => path.includes("12-23"))
        .map(async (path) => (await app.onServer(path))?.text),
    );
    expect(new Set(texts)).toEqual(new Set([`${START}手機寫的\n`, `這台寫的 ${START}`]));
  });

  test("never stored here, a note made offline starts blank and says so", async () => {
    const app = await openWithPhone({ ...FILES, [SETTINGS]: settings() }, DAY, at);
    await ready();
    // The note list may have read it for its preview.
    const { readNote } = app.cache;
    Object.assign(app.cache, {
      readNote: async (path: string) => (path === TEMPLATE ? undefined : readNote(notePath(path))),
    });
    app.goOffline();
    await app.router.navigate({ to: "/settings" });
    await userEvent.click(page.getByRole("main").getByRole("button", { name: /^範本/ }));
    await userEvent.click(page.getByRole("option", { name: "範本/每日" }));
    await expect
      .element(page.getByRole("main").getByRole("button", { name: /^範本.*每日/ }))
      .toBeVisible();
    await app.router.navigate({ to: "/day/$day", params: { day: "2026-12-23" } });
    await expect.element(hint()).toBeVisible();
    await expect.poll(notices).toContain("讀不到範本「範本/每日」，這篇從空白開始。");
    expect(editorText()).toBe("");
  });
});
