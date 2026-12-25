// What the editor itself says, in English and in Japanese; the other tests
// of the editor see it in Chinese.
import { afterEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { showIn } from "../../lib/i18n/testing.ts";
import type { EditorView } from "./index.ts";
import { fakeVault, mountForTest, unmountAll } from "./testing.ts";
import { childPath } from "@kushi/core/core/vault/index.ts";

afterEach(unmountAll);

const NOTE = "\n![](a.png)\n\n```\ncode\n```\n";

const mount = (): EditorView => {
  const vault = fakeVault({ "Plan.md": "gone" });
  return mountForTest(NOTE, {
    linkFiles: vault.linkFiles,
    images: {
      files: vault.linkFiles,
      notePath: childPath(undefined, "n.md"),
      read: vault.readImage,
    },
  });
};

describe("the editor's own words", () => {
  test.each([
    {
      language: "en",
      image: "Can’t find a.png",
      copy: "Copy",
      suggestions: "Link suggestions",
      none: "No matching files",
      task: '"+ Make a task"',
    },
    {
      language: "ja",
      image: "a.png が見つかりません",
      copy: "コピー",
      suggestions: "リンクの候補",
      none: "一致するファイルはありません",
      task: '"＋ タスクにする"',
    },
  ] as const)("in $language", async ({ language, ...said }) => {
    await showIn(language);
    const view = mount();
    await expect.poll(() => document.body.textContent).toContain(said.image);
    expect(document.body.textContent).toContain(said.copy);
    const editor = document.querySelector(".kushi-editor");
    expect(editor && getComputedStyle(editor).getPropertyValue("--kushi-make-task")).toBe(
      said.task,
    );
    view.focus();
    await userEvent.keyboard("[[[[zzz");
    await expect
      .poll(() => document.querySelector("[role=listbox]")?.ariaLabel)
      .toBe(said.suggestions);
    await expect.poll(() => document.body.textContent).toContain(said.none);
  });
});
