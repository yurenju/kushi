// What saving says when it does not go well, in English and in Japanese; the
// tests of the notes and the canvases see it in Chinese.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { childPath } from "@kushi/core/core/vault/index.ts";
import { showIn } from "../../lib/i18n/testing.ts";
import { chineseShown } from "../language-testing.ts";
import { NoticeArea } from "../notice/notice-area.tsx";
import { createNotices } from "../notice/notices.ts";
import { textsOf } from "../testing.tsx";
import { showGone, showKeptBoth, showSaveFailed, showTooLarge } from "./saving-file.ts";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

const LIMIT = 1_500_000;

describe("what saving says", () => {
  test.each([
    {
      language: "en",
      texts: [
        "“Plan” wasn’t saved.",
        "“Long” is over the 1.5 MB limit and wasn’t saved. Delete some of it, and it will be saved.",
        "“Map” is over the 1.5 MB limit and wasn’t saved. Remove some cards or undo the last changes, and it will be saved.",
        "“Moved” is no longer where it was. It may have been deleted or moved.",
        "“Both” was changed elsewhere, and the new version is loaded. Your changes here are in “Copy”.",
      ],
      buttons: ["Try again", "Put it back"],
    },
    {
      language: "ja",
      texts: [
        "「Plan」を保存できませんでした。",
        "「Long」は上限の 1.5 MB を超えるため、保存していません。内容を減らすと保存されます。",
        "「Map」は上限の 1.5 MB を超えるため、保存していません。カードを減らすか、直前の変更を元に戻すと保存されます。",
        "「Moved」は元の場所にありません。削除または移動された可能性があります。",
        "「Both」はほかの場所で変更されたため、新しいバージョンを読み込みました。ここでの変更は「Copy」に保存しました。",
      ],
      buttons: ["再試行", "元の場所に保存"],
    },
  ] as const)("in $language", async ({ language, texts, buttons }) => {
    await showIn(language);
    const notices = createNotices(createManualClock());
    const container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    act(() => root?.render(<NoticeArea notices={notices} immersed={false} />));
    const at = (name: string) => childPath(undefined, name);
    const nothing = () => undefined;
    const open = vi.fn<() => void>();
    act(() => {
      showSaveFailed(notices, at("Plan.md"), nothing);
      showTooLarge(notices, at("Long.md"), LIMIT, open);
      showTooLarge(notices, at("Map.canvas"), LIMIT, nothing);
      showGone(notices, at("Moved.md"), { putBack: nothing, drop: nothing });
      showKeptBoth(notices, at("Both.md"), at("Copy.md"));
    });

    expect(textsOf(".notice-text")).toEqual(texts);
    for (const name of buttons) {
      await expect.element(page.getByRole("button", { name, exact: true })).toBeVisible();
    }
    expect(await chineseShown(language)).toEqual([]);
    // The name in the middle of the sentence opens the note.
    await userEvent.click(page.getByText("Long", { exact: true }));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
