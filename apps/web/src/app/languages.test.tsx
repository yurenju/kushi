// The notes, the sidebar and what is around them with the interface in
// English and in Japanese: what each screen says there, and that nothing on
// it is left in Chinese. Every other test sees them in Chinese.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { blankOfTree, drop, droppedFile, droppedFolder } from "./drop-testing.ts";
import { otherLanguageIn } from "./language-testing.ts";
import {
  addressOf,
  paletteRows,
  renderApp,
  showFileTreeIn,
  showOnComputer,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const NOW = new Date(2026, 11, 10, 22, 0);

const vaultOf = (files: Readonly<Record<string, string>>): MemoryVault =>
  createMemoryVault({ name: "Notes of mine", files });

const open = (vault: MemoryVault, path = "/") =>
  renderApp(path, fakeVaultSource({ start: { _tag: "Ready", vault } }), {
    clock: createManualClock(NOW),
  });

const button = (name: string) => page.getByRole("button", { name, exact: true });
const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
/** By how its name starts: a shortcut may follow. */
const startingWith = (role: "button" | "link" | "menuitem", name: string) =>
  page.getByRole(role, { name: new RegExp(`^${name}`, "u") });
const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
const noticeTexts = () => textsOf(".notice").map((text) => text ?? "");
const chooseInMenuOf = async (name: string, choice: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(startingWith("menuitem", choice));
};

describe("the note list", () => {
  const modified: readonly (readonly [string, Date])[] = [
    ["Now.md", NOW],
    ["Minute.md", new Date(2026, 11, 10, 21, 59)],
    ["Minutes.md", new Date(2026, 11, 10, 21, 50)],
    ["Hours.md", new Date(2026, 11, 10, 19, 0)],
    ["Work/Yesterday.md", new Date(2026, 11, 9)],
    ["Work/Days.md", new Date(2026, 11, 7)],
    ["Work/Month.md", new Date(2026, 11, 1)],
    ["Work/Year.md", new Date(2026, 5, 9)],
    ["Work/Old/Earlier.md", new Date(2024, 2, 1)],
  ];
  const openList = async () => {
    const vault = vaultOf({});
    for (const [path, at] of modified)
      vault.writeOutside(path, path === "Now.md" ? "" : "Text\n", at);
    await open(vault);
    await expect.poll(() => textsOf(".note-list-row").length).toBe(modified.length);
  };

  test.each([
    {
      language: "en",
      headings: ["Today", "Yesterday", "Past 7 days", "This month", "This year", "Earlier"],
      times: ["Just now", "1 min ago", "10 min ago", "3 hr ago", "Yesterday"],
      dates: ["12/7", "12/1", "6/9", "3/2024"],
      count: "9 notes",
      noText: "No text",
      list: "Note list",
      chips: ["All"],
      down: "Top-level folders",
      buttons: ["Search", "New note", "Browse folders…"],
      links: ["Today", "Tasks"],
    },
    {
      language: "ja",
      headings: ["今日", "昨日", "過去 7 日間", "今月", "今年", "それ以前"],
      times: ["たった今", "1 分前", "10 分前", "3 時間前", "昨日"],
      dates: ["12/7", "12/1", "6/9", "2024/3"],
      count: "9 件",
      noText: "本文なし",
      list: "ノート一覧",
      chips: ["すべて"],
      down: "最上位のフォルダ",
      buttons: ["検索", "新規ノート", "フォルダ一覧…"],
      links: ["今日", "タスク"],
    },
  ] as const)("in $language", async ({ language, ...said }) => {
    await showIn(language);
    await openList();
    expect(textsOf(".note-list-heading")).toEqual(said.headings);
    expect(textsOf(".note-list-row time, .note-list-time")).toEqual([...said.times, ...said.dates]);
    expect(textsOf(".note-list-count")).toEqual([said.count]);
    await expect.element(page.getByRole("navigation", { name: said.list })).toBeVisible();
    await expect.poll(() => textsOf(".note-list-preview")[0]).toBe(said.noText);
    expect(textsOf(".filter-chips-path button")).toEqual(said.chips);
    await expect.element(page.getByRole("list", { name: said.down, exact: true })).toBeVisible();
    for (const name of said.buttons)
      await expect.element(startingWith("button", name)).toBeVisible();
    for (const name of said.links) {
      await expect.element(startingWith("link", name)).toBeVisible();
    }
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("the file tree", () => {
  test.each([
    { language: "zh-Hant", order: ["一", "七", "力", "万", "音"] },
    { language: "ja", order: ["一", "音", "七", "万", "力"] },
    { language: "en", order: ["一", "七", "万", "力", "音"] },
  ] as const)("sorts names as $language does", async ({ language, order }) => {
    await showIn(language);
    showFileTreeIn("Notes of mine");
    await open(vaultOf(Object.fromEntries(order.toReversed().map((name) => [`${name}.md`, ""]))));
    await expect.poll(() => textsOf('[role="treeitem"]')).toEqual(order);
  });

  test.each([
    {
      language: "en",
      tree: "File tree",
      items: ["New note", "New canvas", "New folder", "Rename", "Move to…", "Delete"],
      newName: "New name",
      taken: "This folder already has “Plan.md”.",
      slashes: "A name can’t contain “/” or “\\”.",
      ask: "Delete the folder “Work” and the 2 files in it?",
      where: "Goes to the .trash folder in the vault.",
      linked: "1 note outside the folder links to files in it:",
      done: "Moved “Work” to .trash.",
      cancel: "Cancel",
    },
    {
      language: "ja",
      tree: "ファイルツリー",
      items: ["新規ノート", "新規キャンバス", "新規フォルダ", "名前を変更", "移動…", "削除"],
      newName: "新しい名前",
      taken: "このフォルダには「Plan.md」がすでにあります。",
      slashes: "名前に「/」と「\\」は使えません。",
      ask: "フォルダ「Work」と中の 2 件のファイルを削除しますか？",
      where: "保管庫の .trash フォルダに移動します。",
      linked: "フォルダの外の 1 件のノートが、中のファイルにリンクしています：",
      done: "「Work」を .trash に移動しました。",
      cancel: "キャンセル",
    },
  ] as const)("its menu, renaming and deleting in $language", async ({ language, ...said }) => {
    await showIn(language);
    showFileTreeIn("Notes of mine");
    await open(vaultOf({ "Work/Plan.md": "", "Work/List.md": "", "Home.md": "[[Plan]]\n" }));
    await expect.element(page.getByRole("tree", { name: said.tree })).toBeVisible();
    await userEvent.click(row("Work"));
    await userEvent.click(row("Work"), { button: "right" });
    for (const name of said.items) {
      await expect.element(startingWith("menuitem", name)).toBeVisible();
    }
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.keyboard("{Escape}");

    await userEvent.click(row("List"));
    await userEvent.keyboard("{F2}");
    const box = page.getByRole("textbox", { name: said.newName });
    await userEvent.fill(box, "Plan.md");
    await expect.element(page.getByText(said.taken)).toBeVisible();
    await userEvent.fill(box, "a/b");
    await expect.element(page.getByText(said.slashes)).toBeVisible();
    await userEvent.keyboard("{Escape}");

    await chooseInMenuOf("Work", said.items[5]);
    await expect.element(page.getByRole("heading", { name: said.ask })).toBeVisible();
    await expect.element(page.getByText(said.where)).toBeVisible();
    await expect.poll(() => textsOf(".delete-dialog-links")[0]).toContain(said.linked);
    await expect.element(button(said.cancel)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.click(button(said.items[5]));
    await expect.poll(noticeTexts).toEqual([expect.stringContaining(said.done)]);
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("moving", () => {
  test.each([
    {
      language: "en",
      menu: "Move to…",
      title: "Move “Plan.md” to…",
      top: "Notes of mine",
      here: "Current location",
      has: "Already has “Plan.md”",
      move: "Move",
      done: "Updated the links in 2 notes.",
    },
    {
      language: "ja",
      menu: "移動…",
      title: "「Plan.md」の移動先",
      top: "Notes of mine",
      here: "現在の場所",
      has: "「Plan.md」がすでにあります",
      move: "移動",
      done: "2 件のノートのリンクを更新しました。",
    },
  ] as const)("a note other notes link to in $language", async ({ language, ...said }) => {
    await showIn(language);
    showFileTreeIn("Notes of mine");
    await open(
      vaultOf({
        "Plan.md": "",
        "Home.md": "[a](Plan.md)\n",
        "Away.md": "[b](Plan.md)\n",
        "Old/Plan.md": "",
        "Work/List.md": "",
      }),
    );
    await chooseInMenuOf("Plan", said.menu);
    await expect.element(page.getByRole("dialog", { name: said.title })).toBeVisible();
    await expect.element(page.getByText(said.here)).toBeVisible();
    await expect.element(page.getByText(said.has)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
    await expect.element(button(said.move)).toBeInTheDocument();
    await userEvent.click(page.getByRole("dialog").getByText("Work", { exact: true }));
    await expect.poll(noticeTexts).toEqual([expect.stringContaining(said.done)]);
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("the quick switcher and the command palette", () => {
  test.each([
    {
      language: "en",
      switcher: "Quick switcher",
      placeholder: "Note name, or > for commands",
      create: "Create “Fresh”",
      palette: "Command palette",
      query: "sidebar",
      found: "Toggle sidebar",
      none: "No matching commands",
    },
    {
      language: "ja",
      switcher: "クイックスイッチャー",
      placeholder: "ノート名、> でコマンド",
      create: "「Fresh」を作成",
      palette: "コマンドパレット",
      query: "サイドバー",
      found: "サイドバーの表示を切り替え",
      none: "一致するコマンドはありません",
    },
  ] as const)("find by the names in $language", async ({ language, ...said }) => {
    await showIn(language);
    await open(vaultOf({ "Plan.md": "" }), "/n/Plan.md");
    await expect.element(page.getByRole("textbox").first()).toBeVisible();
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
    await expect.element(page.getByRole("dialog", { name: said.switcher })).toBeVisible();
    await expect.element(page.getByPlaceholder(said.placeholder)).toHaveFocus();
    await userEvent.keyboard("Fresh");
    await expect.poll(paletteRows).toEqual([said.create]);
    expect(await otherLanguageIn()).toEqual([]);

    await userEvent.fill(page.getByRole("combobox"), ">");
    await expect.element(page.getByRole("dialog", { name: said.palette })).toBeVisible();
    await expect.poll(() => paletteRows().length).toBeGreaterThan(10);
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.fill(page.getByRole("combobox"), `>${said.query}`);
    await expect.poll(paletteRows).toEqual([said.found]);
    await userEvent.fill(page.getByRole("combobox"), ">zzz");
    await expect.element(page.getByText(said.none)).toBeVisible();
  });
});

describe("importing", () => {
  test.each([
    {
      language: "en",
      title: "Import “Papers” into “Notes of mine”?",
      facts: ["Into", "Notes", "Other files", "Total size"],
      size: "1.2 KB",
      once: /^This is a one-time copy\./u,
      go: "Import",
      done: "Imported into “Notes of mine”. Notes: 2, other files: 1.",
      copies: "1 note has the name of one that was there but different content, so it was saved as",
    },
    {
      language: "ja",
      title: "「Papers」を「Notes of mine」にインポートしますか？",
      facts: ["インポート先", "ノート", "その他のファイル", "合計サイズ"],
      size: "1.2 KB",
      once: /^これは一度だけのコピーです。/u,
      go: "インポート",
      done: "ノート 2 件とその他のファイル 1 件を「Notes of mine」にインポートしました。",
      copies: "1 件は既存のノートと同じ名前で内容が違うため、",
    },
  ] as const)("a folder in $language", async ({ language, ...said }) => {
    await showIn(language);
    showFileTreeIn("Notes of mine");
    await open(vaultOf({ "Papers/a.md": "another\n" }));
    await expect.element(row("Papers")).toBeVisible();
    drop(blankOfTree(), [
      droppedFolder("Papers", [
        droppedFile("a.md", "x".repeat(600)),
        droppedFile("b.md", "x".repeat(600)),
        droppedFile("c.png", "x"),
      ]),
    ]);
    await expect.element(page.getByRole("heading", { name: said.title })).toBeVisible();
    expect(textsOf("dialog[open] dt")).toEqual(said.facts);
    expect(textsOf("dialog[open] dd").at(-1)).toBe(said.size);
    await expect.element(page.getByText(said.once)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.click(button(said.go));
    await expect.poll(noticeTexts).toEqual([expect.stringContaining(said.done)]);
    expect(noticeTexts()[0]).toContain(said.copies);
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("a phone", () => {
  test.each([
    {
      language: "en",
      icons: ["Browse folders", "New note"],
      buttons: ["Today", "Tasks", "Search", "More"],
      back: "Up one folder",
      contents: "Folder contents",
      more: "More",
      items: ["Rename", "Move to…"],
      breadcrumb: "Breadcrumb",
      folder: "Open the menu of “Work”",
    },
    {
      language: "ja",
      icons: ["フォルダ一覧", "新規ノート"],
      buttons: ["今日", "タスク", "検索", "その他"],
      back: "上のフォルダに戻る",
      contents: "フォルダの内容",
      more: "その他",
      items: ["名前を変更", "移動…"],
      breadcrumb: "パンくずリスト",
      folder: "「Work」のメニューを開く",
    },
  ] as const)("its list, a folder and a note in $language", async ({ language, ...said }) => {
    await showIn(language);
    await showOnPhone();
    const { router } = await open(vaultOf({ "Work/Plan.md": "Text\n", "Work/Old/a.md": "" }));
    for (const name of said.icons) {
      await expect.element(page.getByLabelText(name, { exact: true })).toBeVisible();
    }
    expect(textsOf(".phone-bar-button").filter((_, index) => index !== 3)).toEqual(said.buttons);
    expect(await otherLanguageIn()).toEqual([]);
    await router.navigate({ to: "/f/$", params: { _splat: "Work" } });
    await expect.element(page.getByLabelText(said.back, { exact: true })).toBeVisible();
    await expect.element(page.getByLabelText(said.contents, { exact: true })).toBeVisible();
    await userEvent.click(button(said.more));
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.keyboard("{Escape}");
    await router.navigate({ to: "/n/$", params: { _splat: "Work/Plan.md" } });
    expect(addressOf(router)).toBe("/n/Work/Plan.md");
    await expect.element(button(said.folder)).toBeVisible();
    await userEvent.click(button(said.more));
    for (const name of said.items) await expect.element(item(name)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
    await showOnComputer();
    await expect.element(page.getByRole("navigation", { name: said.breadcrumb })).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("a problem and a page that is not there", () => {
  test.each([
    {
      language: "en",
      mark: "Mark a problem…",
      dialog: "Mark a problem",
      question: "What just happened? (optional)",
      download: "Download the diagnostic file",
      notFound: "Note not found",
      noPage: "Page not found",
    },
    {
      language: "ja",
      mark: "問題を記録…",
      dialog: "問題を記録",
      question: "何が起きましたか？（省略可）",
      download: "診断ファイルをダウンロード",
      notFound: "ノートが見つかりません",
      noPage: "ページが見つかりません",
    },
  ] as const)("in $language", async ({ language, ...said }) => {
    await showIn(language);
    const { router } = await open(vaultOf({ "Plan.md": "" }), "/n/Missing.md");
    await expect.element(page.getByText(said.notFound)).toBeVisible();
    await userEvent.click(button("Notes of mine"));
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.click(item(said.mark));
    await expect.element(page.getByRole("dialog", { name: said.dialog })).toBeVisible();
    await expect.element(page.getByRole("textbox", { name: said.question })).toBeVisible();
    await expect.element(button(said.download)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.keyboard("{Escape}");
    router.history.push("/nowhere/at/all");
    await expect.element(page.getByRole("heading", { name: said.noPage })).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("the names Kushi gives files and folders", () => {
  test.each([
    {
      language: "en",
      items: ["New note", "New canvas", "New folder"],
      made: ["Untitled.md", "Untitled 2.md", "Untitled.canvas"],
      folder: "Untitled folder",
      importing: "Import",
      copied: "Plan (imported 12-10 22.00).md",
      done: "… (imported 12-10 22.00)",
    },
    {
      language: "ja",
      items: ["新規ノート", "新規キャンバス", "新規フォルダ"],
      made: ["無題.md", "無題 2.md", "無題.canvas"],
      folder: "無題のフォルダ",
      importing: "インポート",
      copied: "Plan（インポート 12-10 22.00）.md",
      done: "…（インポート 12-10 22.00）",
    },
  ] as const)("are in $language, those there already left as they are", async (said) => {
    await showIn(said.language);
    showFileTreeIn("Notes of mine");
    const vault = vaultOf({ "Plan.md": "old", "未命名.md": "" });
    const { router } = await open(vault);
    const pressAtTop = async (choice: string) => {
      const { left, bottom } = blankOfTree().getBoundingClientRect();
      blankOfTree().dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, clientX: left + 20, clientY: bottom - 5 }),
      );
      await userEvent.click(startingWith("menuitem", choice));
    };
    await expect.element(row("未命名")).toBeVisible();

    for (const made of said.made) {
      await pressAtTop(made.endsWith(".canvas") ? said.items[1] : said.items[0]);
      await expect.poll(() => addressOf(router)).toBe(`/n/${made}`);
      expect(vault.textOf(made)).toBe("");
    }
    await pressAtTop(said.items[2]);
    await expect.element(page.getByRole("textbox").first()).toHaveValue(said.folder);
    await userEvent.keyboard("{Escape}");

    drop(blankOfTree(), [droppedFile("Plan.md", "new")]);
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: said.importing }));
    await expect.poll(() => vault.textOf(said.copied)).toBe("new");
    await expect.poll(noticeTexts).toEqual([expect.stringContaining(said.done)]);
    expect(vault.textOf("未命名.md")).toBe("");
  });
});
