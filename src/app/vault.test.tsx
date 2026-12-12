import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import type { ResumeOutcome } from "../adapters/vault-source.ts";
import { createMemoryVault } from "../core/vault/memory-vault.ts";
import { createSampleVault, SAMPLE_NOTE, SAMPLE_NOTE_PATH } from "../core/vault/sample-vault.ts";
import { addressOf, renderApp } from "./testing.tsx";

afterEach(() => {
  document.body.replaceChildren();
});

const noVault = (pick?: "sample") =>
  fakeVaultSource({
    start: { _tag: "NoVault" },
    ...(pick === "sample" && {
      pick: () => ({ _tag: "Opened", vault: createSampleVault() }),
    }),
  });
const sampleReady = () => fakeVaultSource({ start: { _tag: "Ready", vault: createSampleVault() } });

const sidebar = () => page.getByRole("complementary");
const tree = () => page.getByRole("navigation", { name: "目錄樹" });
const editorText = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");

describe("before a vault is open", () => {
  test("the whole screen is one sentence and 開啟目錄, with no sidebar", async () => {
    await renderApp("/", noVault());
    await expect.element(page.getByText("選一個裝 Markdown 檔案的目錄當作筆記庫。")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "開啟目錄" })).toBeVisible();
    expect(sidebar().query()).toBeNull();
  });

  test("cancelling the folder picker leaves the screen as it was", async () => {
    await renderApp("/", noVault());
    await userEvent.click(page.getByRole("button", { name: "開啟目錄" }));
    await expect.element(page.getByRole("button", { name: "開啟目錄" })).toBeVisible();
    expect(sidebar().query()).toBeNull();
  });

  test("a browser that cannot open folders says so, and offers nothing to click", async () => {
    await renderApp("/", fakeVaultSource({ start: { _tag: "Unsupported" } }));
    await expect
      .element(page.getByText("這個瀏覽器不能開啟電腦上的目錄。請改用 Chrome 或 Edge。"))
      .toBeVisible();
    expect(page.getByRole("button", { name: "開啟目錄" }).query()).toBeNull();
    expect(sidebar().query()).toBeNull();
  });
});

describe("coming back to the vault opened last time", () => {
  const needsPermission = (resume?: () => ResumeOutcome) =>
    fakeVaultSource({
      start: { _tag: "NeedsPermission", name: "我的筆記" },
      pick: () => ({ _tag: "Opened", vault: createMemoryVault({ name: "別的", files: { "別的.md": "" } }) }),
      ...(resume !== undefined && { resume }),
    });
  const continueButton = () => page.getByRole("button", { name: "繼續使用「我的筆記」" });

  test("still allowed, it shows the file tree straight away and opens the note in the address", async () => {
    await renderApp("/n/日記/2026-12-10.md", sampleReady());
    await expect.element(tree()).toBeVisible();
    await expect.poll(editorText).toBe("# 2026-12-10\n\n今天把側欄做出來了。\n");
  });

  test("needing the browser's permission again, the whole screen asks to continue", async () => {
    await renderApp("/", needsPermission());
    await expect
      .element(page.getByText("要繼續讀寫「我的筆記」，需要瀏覽器的許可。"))
      .toBeVisible();
    await expect.element(continueButton()).toBeVisible();
    await expect.element(page.getByRole("button", { name: "開啟其他目錄" })).toBeVisible();
    expect(sidebar().query()).toBeNull();
  });

  test("continuing and being allowed opens the vault, at the address it was opened at", async () => {
    const { router } = await renderApp(
      "/n/日記/2026-12-10.md",
      needsPermission(() => ({ _tag: "Resumed", vault: createSampleVault() })),
    );
    await userEvent.click(continueButton());
    await expect.element(tree()).toBeVisible();
    await expect.poll(editorText).toBe("# 2026-12-10\n\n今天把側欄做出來了。\n");
    expect(addressOf(router)).toBe("/n/日記/2026-12-10.md");
  });

  test("being refused leaves the screen as it was, to ask again", async () => {
    let asked = 0;
    await renderApp(
      "/",
      needsPermission(() => {
        asked += 1;
        return { _tag: "Denied" };
      }),
    );
    await userEvent.click(continueButton());
    await expect.poll(() => asked).toBe(1);
    await expect.element(continueButton()).toBeVisible();
    await userEvent.click(continueButton());
    await expect.poll(() => asked).toBe(2);
    expect(sidebar().query()).toBeNull();
  });

  test("a folder gone by the time permission is given goes back to 開啟目錄", async () => {
    await renderApp("/", needsPermission(() => ({ _tag: "Gone" })));
    await userEvent.click(continueButton());
    await expect.element(page.getByRole("button", { name: "開啟目錄" })).toBeVisible();
    expect(continueButton().query()).toBeNull();
  });

  test("開啟其他目錄 opens the folder picked instead", async () => {
    await renderApp("/", needsPermission());
    await userEvent.click(page.getByRole("button", { name: "開啟其他目錄" }));
    await expect.element(tree()).toBeVisible();
    await expect.element(page.getByRole("link", { name: "別的.md" })).toBeVisible();
  });

  test("cancelling the picker from 開啟其他目錄 leaves the screen as it was", async () => {
    await renderApp("/", fakeVaultSource({ start: { _tag: "NeedsPermission", name: "我的筆記" } }));
    await userEvent.click(page.getByRole("button", { name: "開啟其他目錄" }));
    await expect.element(continueButton()).toBeVisible();
    expect(sidebar().query()).toBeNull();
  });
});

describe("opening a vault", () => {
  test("shows the sidebar with the file tree, and asks to pick a note", async () => {
    await renderApp("/", noVault("sample"));
    await userEvent.click(page.getByRole("button", { name: "開啟目錄" }));
    await expect.element(tree()).toBeVisible();
    await expect.element(page.getByText("從左邊選一篇筆記。")).toBeVisible();
    expect(page.getByRole("button", { name: "開啟目錄" }).query()).toBeNull();
  });

  test("keeps the address it was opened at, so a note in it opens", async () => {
    const { router } = await renderApp("/n/日記/2026-12-10.md", noVault("sample"));
    await userEvent.click(page.getByRole("button", { name: "開啟目錄" }));
    await expect.poll(editorText).toBe("# 2026-12-10\n\n今天把側欄做出來了。\n");
    expect(addressOf(router)).toBe("/n/日記/2026-12-10.md");
  });
});

describe("the file tree", () => {
  const rowNames = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-entry-path]"),
      (row) => row.dataset["entryPath"],
    );

  test("starts with every folder closed, folders first, hidden entries left out", async () => {
    await renderApp("/", sampleReady());
    await expect.element(tree()).toBeVisible();
    // Chinese names in stroke order (日 4, 收 6, 附 8, 專 11; 一 1, 在 6), then Latin.
    expect(rowNames()).toEqual([
      "日記",
      "收件匣",
      "附件",
      "專案",
      "一個名字很長很長很長很長很長很長的筆記，長到側欄放不下.md",
      "在咖啡店寫字的一年.md",
      "README.md",
    ]);
  });

  test("opens and closes a folder when it is clicked, numbers in order", async () => {
    await renderApp("/", sampleReady());
    const diary = page.getByRole("button", { name: "日記" });
    await userEvent.click(diary);
    await expect.element(diary).toHaveAttribute("aria-expanded", "true");
    expect(rowNames()).toContain("日記/2026-12-9.md");
    expect(rowNames().filter((path) => path?.startsWith("日記/"))).toEqual([
      "日記/2026-12-9.md",
      "日記/2026-12-10.md",
      "日記/2026-12-11.md",
    ]);
    await userEvent.click(diary);
    await expect.element(diary).toHaveAttribute("aria-expanded", "false");
    expect(rowNames()).not.toContain("日記/2026-12-9.md");
  });

  test("lists files that are not notes, but clicking one does nothing", async () => {
    const { router } = await renderApp("/", sampleReady());
    await userEvent.click(page.getByRole("button", { name: "附件" }));
    const image = page.getByText("咖啡豆.jpg");
    await expect.element(image).toBeVisible();
    expect(page.getByRole("link", { name: "咖啡豆.jpg" }).query()).toBeNull();
    await userEvent.click(image);
    expect(addressOf(router)).toBe("/");
  });
});

describe("opening a note", () => {
  test("clicking a note opens it in the editor at /n/<path>, marked as current", async () => {
    const { router } = await renderApp("/", sampleReady());
    await userEvent.click(page.getByRole("link", { name: SAMPLE_NOTE_PATH }));
    await expect.poll(editorText).toBe(SAMPLE_NOTE);
    expect(addressOf(router)).toBe(`/n/${SAMPLE_NOTE_PATH}`);
    await expect
      .element(page.getByRole("link", { name: SAMPLE_NOTE_PATH }))
      .toHaveAttribute("aria-current", "page");
    expect(page.getByText("從左邊選一篇筆記。").query()).toBeNull();
  });

  test("going back opens the note before", async () => {
    const { router } = await renderApp("/", sampleReady());
    await userEvent.click(page.getByRole("link", { name: "README.md" }));
    await expect.poll(editorText).toBe("# 我的筆記\n");
    await userEvent.click(page.getByRole("button", { name: "日記" }));
    await userEvent.click(page.getByRole("link", { name: "2026-12-11.md" }));
    await expect.poll(editorText).toBe("# 2026-12-11\n");
    await expect
      .element(page.getByRole("link", { name: "README.md" }))
      .not.toHaveAttribute("aria-current");

    router.history.back();
    await expect.poll(editorText).toBe("# 我的筆記\n");
    expect(addressOf(router)).toBe("/n/README.md");
    router.history.forward();
    await expect.poll(editorText).toBe("# 2026-12-11\n");
  });

  test("an address to a note opens it straight away", async () => {
    await renderApp("/n/專案/Kushi/設計.md", sampleReady());
    await expect.poll(editorText).toBe("# 設計\n\n一切從筆記出發。\n");
  });

  test.each([
    ["no such file", "/n/日記/沒有這篇.md"],
    ["a folder", "/n/日記"],
    ["a file that is not a note", "/n/附件/咖啡豆.jpg"],
    ["no path at all", "/n/"],
  ])("an address to %s says the note is not found", async (_, path) => {
    await renderApp(path, sampleReady());
    await expect.element(page.getByText("找不到筆記")).toBeVisible();
    expect(document.querySelector("[contenteditable]")).toBeNull();
  });
});
