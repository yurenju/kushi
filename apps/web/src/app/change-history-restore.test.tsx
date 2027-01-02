// Restoring a note to one of its versions (還原) from its change history (修改紀錄), and undoing that.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  button,
  heading,
  listed,
  NOTE,
  openHistory,
  PHONE,
  session,
  shown,
  WRITTEN,
} from "./history/testing.ts";
import { clickBeside } from "./panes-testing.ts";
import { addressOf, runInPalette, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const LAST = WRITTEN[5]?.[2];
/** What it was at 14:52, the end of 14:18–14:52. */
const THEN = WRITTEN[3]?.[2];
const MINUTE = 60 * 1000;

const noteText = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");
const notice = () => document.querySelector(".notice-text")?.textContent;
const notices = () =>
  [...document.querySelectorAll(".notice-text")].map((text) => text.textContent).join("\n");
const restoring = () => button("還原成這一版");
const inDialog = (name: string) => page.getByRole("dialog").getByRole("button", { name });
/** Restores what 14:18–14:52 left. */
const restore = async () => {
  await userEvent.click(session("14:18–14:52"));
  await userEvent.click(restoring());
  await userEvent.click(inDialog("還原"));
};

describe("還原成這一版", () => {
  test("asks first, then the note is as it was, and 復原 brings back what it said", async () => {
    const { router, textOf } = await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await userEvent.click(restoring());
    const dialog = page.getByRole("dialog", { name: "還原成 1 月 1 日 14:52 的內容？" });
    await expect.element(dialog.getByText(/現在的內容會留在修改紀錄/u)).toBeVisible();
    await userEvent.click(inDialog("取消"));
    await expect.element(restoring()).toHaveFocus();
    expect(await textOf()).toBe(LAST);

    await userEvent.click(restoring());
    await userEvent.click(inDialog("還原"));
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(notice()).toBe("「檸檬樹」已還原成 1 月 1 日 14:52 的內容。");
    await expect.poll(noteText).not.toContain("半天假");
    expect(await textOf()).toBe(THEN);

    await userEvent.click(button("復原"));
    await expect.poll(notice).toBe("「檸檬樹」已回到還原之前的內容。");
    await expect.poll(noteText).toContain("半天假");
    expect(await textOf()).toBe(LAST);
  });

  test("keeps what was typed just before: it is in the history, and 復原 brings it back", async () => {
    const { textOf } = await openHistory(`/n/${NOTE}`);
    await expect.poll(noteText).toContain("半天假");
    document.querySelector<HTMLElement>(".kushi-editor-text")?.focus();
    await userEvent.keyboard("{Control>}{End}{/Control}然後呢？");
    await runInPalette("修改紀錄");
    await restore();
    await expect.poll(notice).toContain("已還原成");
    expect(await textOf()).toBe(THEN);
    await userEvent.click(button("復原"));
    await expect.poll(notice).toContain("已回到還原之前");
    expect(await textOf()).toBe(`${LAST}然後呢？`);
  });

  test("keeps what is being typed in a pane beside, not saved yet", async () => {
    const { textOf } = await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await expect.element(restoring()).toBeVisible();
    await clickBeside(document.querySelector(".breadcrumb a") ?? document.body);
    await expect.poll(noteText).toContain("半天假");
    document.querySelector<HTMLElement>(".kushi-editor-text")?.focus();
    await userEvent.keyboard("{Control>}{End}{/Control}然後呢？");
    expect(await textOf()).toBe(LAST);
    await userEvent.click(restoring());
    await userEvent.click(inDialog("還原"));
    await expect.poll(notice).toContain("已還原成");
    expect(await textOf()).toBe(THEN);
    await userEvent.click(button("復原"));
    await expect.poll(notice).toContain("已回到還原之前");
    expect(await textOf()).toBe(`${LAST}然後呢？`);
  });

  test("leaves a note changed elsewhere, with something typed here and not saved yet too", async () => {
    const { save, pass, textOf } = await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await clickBeside(document.querySelector(".breadcrumb a") ?? document.body);
    await expect.poll(noteText).toContain("半天假");
    document.querySelector<HTMLElement>(".kushi-editor-text")?.focus();
    await userEvent.keyboard("{Control>}{End}{/Control}然後呢？");
    pass(60 * MINUTE);
    const pressed = restoring().element();
    await save(PHONE, "手機上寫的。");
    // At once: neither is the page told of that yet, nor has the editor lost the focus and saved.
    if (pressed instanceof HTMLElement) pressed.click();
    await expect.poll(notices).toContain("「檸檬樹」沒有還原，因為剛剛又有人改過。");
    expect(page.getByRole("dialog").all()).toHaveLength(0);
    expect(await textOf()).toBe("手機上寫的。");
  });

  test("leaves a note changed elsewhere meanwhile, says so, and lists that change", async () => {
    const { router, save, pass, textOf } = await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await userEvent.click(restoring());
    pass(60 * MINUTE);
    await save(PHONE, "手機上寫的。");
    await userEvent.click(inDialog("還原"));
    await expect.poll(notice).toMatch(/^「檸檬樹」沒有還原，因為剛剛又有人改過。/u);
    expect(await textOf()).toBe("手機上寫的。");
    expect(listed()[0]).toHaveLength(3);
    expect(addressOf(router)).toBe(`/history/${NOTE}`);
    await expect.element(heading()).toHaveTextContent("1 月 1 日 14:18–14:52");
  });

  test("is not there for the newest, which the note is", async () => {
    await openHistory();
    await expect.poll(shown).toHaveLength(2);
    expect(restoring().all()).toHaveLength(0);
  });

  test("is off offline, which it says", async () => {
    const { setReachable } = await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await expect.element(restoring()).toBeEnabled();
    setReachable(false);
    await expect.element(restoring()).toHaveAttribute("aria-disabled", "true");
    await expect.element(restoring()).toHaveAccessibleDescription("離線時不能還原。");
    restoring()
      .element()
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(page.getByRole("dialog").all()).toHaveLength(0);
    setReachable(true);
    await expect.element(restoring()).toHaveAttribute("aria-disabled", "false");
  });

  test("says so when the connection goes while it asks", async () => {
    const { setReachable, textOf } = await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await userEvent.click(restoring());
    setReachable(false);
    await userEvent.click(inDialog("還原"));
    await expect.poll(notice).toBe("「檸檬樹」沒有還原，因為離線中。");
    expect(await textOf()).toBe(LAST);
  });

  test("on a phone, leads to the note too", async () => {
    await showOnPhone();
    const { router, textOf } = await openHistory();
    await restore();
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(await textOf()).toBe(THEN);
    await userEvent.click(button("復原"));
    await expect.poll(() => textOf()).toBe(LAST);
  });
});

describe("復原", () => {
  test("leaves what was written since the note was restored, and leads to its history", async () => {
    const { save, pass, textOf } = await openHistory();
    await restore();
    await expect.poll(notice).toContain("已還原成");
    pass(20 * MINUTE);
    await save(PHONE, "手機上寫的。");
    await userEvent.click(button("復原"));
    await expect.poll(notice).toContain("沒有復原，因為還原之後又改過了");
    expect(await textOf()).toBe("手機上寫的。");
    await userEvent.click(page.getByRole("button", { name: "修改紀錄", exact: true }));
    await expect.poll(() => shown().join("")).toContain("手機上寫的");
  });

  test("finds the note where it was moved since", async () => {
    const { textOf } = await openHistory();
    await restore();
    await expect.poll(notice).toContain("已還原成");
    await runInPalette("改名");
    await userEvent.keyboard("{Control>}a{/Control}樹{Enter}");
    await expect.poll(() => document.querySelector("h1")?.textContent).toContain("樹");
    // Typing put it away.
    document.dispatchEvent(new MouseEvent("mousemove"));
    const restored = () =>
      [...document.querySelectorAll(".notice")].find((one) => one.textContent.includes("已還原成"));
    await expect.poll(restored).toBeDefined();
    await userEvent.click(restored()?.querySelector(".notice-actions button") ?? document.body);
    await expect.poll(notices).toContain("「樹」已回到還原之前的內容。");
    expect(await textOf("散文/樹.md")).toBe(LAST);
  });

  test("can be tried again once the server is reached", async () => {
    const { setReachable, textOf } = await openHistory();
    await restore();
    await expect.poll(notice).toContain("已還原成");
    setReachable(false);
    await userEvent.click(button("復原"));
    await expect.poll(notice).toBe("「檸檬樹」沒有復原，因為離線中。");
    setReachable(true);
    await userEvent.click(button("再試一次"));
    await expect.poll(() => textOf()).toBe(LAST);
  });
});
