// The vault list, signing in to a server, the sync status and syncing to a
// folder with the interface in English and in Japanese: what each says
// there, and that nothing on it is left in Chinese.
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { err, ok, panic } from "@kushi/core/lib/result/index.ts";
import { browserOnSystem, deviceNameOf } from "@kushi/core/sync/device-name.ts";
import type { VaultList } from "../adapters/vault-source.ts";
import { SignInFailed } from "../adapters/vault-source.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { otherLanguageIn } from "./language-testing.ts";
import { LocalCopyFolderDialog } from "./shell/local-copy-folder-dialog.tsx";
import { StopSyncDialog } from "./shell/stop-sync-dialog.tsx";
import { ShownSyncProvider, SyncStatus } from "./shell/sync-status.tsx";
import { textsOf } from "./testing.tsx";
import { createImportRun, ImportRunContext } from "./vault/import-progress.ts";
import { DeleteVaultDialog } from "./vault/delete-vault-dialog.tsx";
import type { RemoteView } from "./vault/remote-status.ts";
import { VaultDeletedScreen } from "./vault/vault-deleted-screen.tsx";
import { VaultListScreen } from "./vault/vault-list.tsx";

const unmounts: (() => void)[] = [];

const unmountAll = () => {
  for (const unmount of unmounts.splice(0)) unmount();
  document.body.replaceChildren();
};

afterEach(unmountAll);

const render = async (node: ReactNode): Promise<void> => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  // The system's back closes a dialog, so what is shown is in a router.
  const router = createRouter({
    history: createMemoryHistory(),
    routeTree: createRootRoute({ component: () => node }),
  });
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await router.load();
  });
  unmounts.push(() => act(() => root.unmount()));
};

const button = (name: string) => page.getByRole("button", { name, exact: true });
const nothing = () => undefined;

/** What the vault list asks of a server, none of which these tests do but signing in. */
const signInAtList = {
  suggestedAddress: "",
  canSyncToFolder: true,
  signIn: async () => err(new SignInFailed("invalidAddress")),
  choose: () => panic("not asked for here"),
  create: () => panic("not asked for here"),
  setOfflineAccess: nothing,
  signOutEffects: () => panic("not asked for here"),
  signOut: () => panic("not asked for here"),
  contents: () => panic("not asked for here"),
  remove: () => panic("not asked for here"),
  restore: () => panic("not asked for here"),
  deletedElsewhere: () => panic("not asked for here"),
  leave: nothing,
};

describe("the vault list", () => {
  const MINUTE = 60_000;
  const synced = (id: string, minutes: number) => ({
    id,
    name: id,
    offlineAccess: "folder" as const,
    localCopy: { folder: "Notes", syncedAt: new Date(Date.now() - minutes * MINUTE) },
  });
  const server = {
    signIn: signInAtList,
    onChoose: nothing,
    onCreate: async () => false,
    onSetOfflineAccess: nothing,
    onDelete: async () => false,
    onRestore: async () => undefined,
    onRetry: nothing,
  };
  const show = async (list: VaultList) =>
    await render(
      <VaultListScreen
        list={list}
        server={server}
        onOpenFolder={nothing}
        onRemoveFolder={async () => undefined}
        onPickFolder={nothing}
      />,
    );

  test.each([
    {
      language: "en",
      headings: ["Folders on this computer", "notes.example"],
      access: [
        "Local mode",
        "Keeps only notes you’ve opened",
        "Keeps all notes in the browser",
        "Syncs to the folder “Notes” · synced just now",
        "Syncs to the folder “Notes” · synced 1 minute ago",
        "Syncs to the folder “Notes” · synced 3 hours ago",
        "Syncs to the folder “Notes” · synced 2 days ago",
      ],
      signedIn: "Signed in",
      more: "More",
      items: ["Open", "Offline access…"],
      create: "Create a vault on the server…",
      name: "Vault name",
      creating: "Create vault",
      notCreated: /^Couldn’t create this vault\./u,
      first: "Choose a folder of Markdown files as your vault.",
      connect: "Connect to a Kushi server",
      address: "Server address",
      signIn: "Sign in",
      invalid: "This isn’t a server’s address.",
      unreachable: "Can’t reach the Kushi server notes.example.",
      again: "Try again",
    },
    {
      language: "ja",
      headings: ["このパソコンのフォルダ", "notes.example"],
      access: [
        "ローカルモード",
        "開いたノートだけ保存",
        "ブラウザにすべてのノートを保存",
        "パソコンのフォルダ「Notes」と同期 · たった今同期",
        "パソコンのフォルダ「Notes」と同期 · 1 分前に同期",
        "パソコンのフォルダ「Notes」と同期 · 3 時間前に同期",
        "パソコンのフォルダ「Notes」と同期 · 2 日前に同期",
      ],
      signedIn: "サインイン済み",
      more: "その他",
      items: ["開く", "オフラインアクセス…"],
      create: "サーバーに保管庫を作成…",
      name: "保管庫の名前",
      creating: "保管庫を作成",
      notCreated: /^この保管庫を作成できません。/u,
      first: "Markdown ファイルのあるフォルダを保管庫として選びます。",
      connect: "Kushi サーバーに接続",
      address: "サーバーのアドレス",
      signIn: "サインイン",
      invalid: "これはサーバーのアドレスではありません。",
      unreachable: "Kushi サーバー notes.example に接続できません。",
      again: "再試行",
    },
  ] as const)("and signing in, in $language", async ({ language, ...said }) => {
    await showIn(language);
    await show({
      canOpenFolders: true,
      folders: [{ id: "1", name: "Drafts" }],
      server: {
        _tag: "SignedIn",
        server: "https://notes.example",
        vaults: [
          { id: "Work", name: "Work", offlineAccess: "opened" },
          { id: "Home", name: "Home", offlineAccess: "browser" },
          synced("Now", 0),
          synced("Minute", 1),
          synced("Hours", 200),
          synced("Days", 60 * 50),
        ],
      },
    });
    expect(textsOf(".vault-list-heading > span:first-child")).toEqual(said.headings);
    expect(textsOf(".vault-list-access")).toEqual(said.access);
    await expect.element(page.getByText(said.signedIn, { exact: true })).toBeVisible();
    await userEvent.click(button(said.more).nth(1));
    for (const name of said.items) {
      await expect.element(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
    }
    expect(await otherLanguageIn()).toEqual([]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(button(said.create));
    await userEvent.fill(page.getByRole("textbox", { name: said.name }), "Work");
    await userEvent.click(button(said.creating));
    await expect.element(page.getByText(said.notCreated)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);

    unmountAll();
    await show({ canOpenFolders: true, folders: [] });
    await expect.element(page.getByText(said.first)).toBeVisible();
    await userEvent.click(button(said.connect));
    await userEvent.fill(page.getByRole("textbox", { name: said.address }), "x");
    await userEvent.click(button(said.signIn));
    await expect.element(page.getByText(said.invalid)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);

    unmountAll();
    await show({
      canOpenFolders: true,
      folders: [],
      server: { _tag: "Trouble", server: "https://notes.example", trouble: "unreachable" },
    });
    await expect.element(page.getByText(said.unreachable)).toBeVisible();
    await expect.element(button(said.again)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("deleted vaults", () => {
  const DAY = 24 * 60 * 60_000;

  test.each([
    {
      language: "en",
      dialog: [
        "Delete the vault “Work”?",
        "3 articles are published on a website.",
        "This vault has 2,140 notes, 1 other file, and 212 tasks.",
        "The folder “Notes” on this computer and its files stay.",
      ],
      box: "Type “Work” to confirm",
      screen: [
        "“Work” was deleted",
        "on “Chrome on Windows”. You can restore it within 30 days.",
        "This device has changes to 2 notes that haven’t reached the server.",
        "The folder “Notes” on this computer and its files are all still there.",
      ],
      buttons: ["Back to the vault list", "Restore vault"],
    },
    {
      language: "ja",
      dialog: [
        "保管庫「Work」を削除しますか？",
        "3 件の記事がサイトに公開されています。",
        "ノート 2,140 件、その他のファイル 1 件、タスク 212 件が、すべての端末から消えます。",
        "パソコンのフォルダ「Notes」と中のファイルは残り",
      ],
      box: "確認のため「Work」と入力",
      screen: [
        "「Work」は削除されました",
        "「Windows の Chrome」で削除されました。30 日以内なら復元できます。",
        "ノート 2 件の変更がサーバーに届かずに残っています。",
        "パソコンのフォルダ「Notes」と中のファイルはすべて残っていますが",
      ],
      buttons: ["保管庫の一覧に戻る", "保管庫を復元"],
    },
  ] as const)("in $language", async ({ language, dialog, box, screen, buttons }) => {
    await showIn(language);
    await render(
      <DeleteVaultDialog
        vaultName="Work"
        folder="Notes"
        look={async () => ok({ notes: 2140, otherFiles: 1, tasks: 212, published: 3 })}
        onDelete={async () => false}
        onClose={nothing}
      />,
    );
    const said = () => document.querySelector("dialog")?.textContent;
    for (const text of dialog) await expect.poll(said).toContain(text);
    await expect.element(page.getByRole("textbox", { name: box })).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);

    unmountAll();
    const deleted = {
      vault: {
        id: "Work",
        name: "Work",
        deletedAt: Date.now() - 2 * DAY,
        by: deviceNameOf("Kushi", browserOnSystem({ browser: "Chrome", system: "Windows" })),
      },
      unsent: 2,
      folder: "Notes",
    };
    await render(
      <VaultDeletedScreen
        deleted={deleted}
        now={new Date()}
        server={signInAtList}
        list={async () => ({ canOpenFolders: true, folders: [] })}
        onOpen={nothing}
        onList={nothing}
      />,
    );
    const shown = () => document.querySelector("main")?.textContent ?? "";
    for (const text of screen) expect(shown()).toContain(text);
    expect(textsOf("main button")).toEqual(buttons);
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("the sync status and its details", () => {
  const view = (overrides: Partial<RemoteView>): RemoteView => ({
    online: true,
    pending: 0,
    syncing: false,
    transferring: false,
    lastSynced: undefined,
    server: "https://notes.example",
    offlineAccess: "folder",
    setOfflineAccess: nothing,
    localFolder: "Notes",
    ...overrides,
  });
  /** What the top bar and the details say of `remote`. */
  const said = async (remote: RemoteView): Promise<readonly [string, string]> => {
    unmountAll();
    const clock = createManualClock();
    await render(
      <ImportRunContext value={createImportRun()}>
        <ShownSyncProvider remote={remote} clock={clock}>
          <SyncStatus vaultName="Work" remote={remote} onOpenFile={nothing} />
        </ShownSyncProvider>
      </ImportRunContext>,
    );
    act(() => clock.advance(10_000));
    await userEvent.click(page.getByRole("button").first());
    await expect.poll(() => textsOf(".sync-details-heading").length).toBe(1);
    return [textsOf(".sync-status")[0] ?? "", textsOf(".sync-details-heading")[0] ?? ""];
  };
  const tooLarge = {
    path: "Talk.mp4",
    reason: { _tag: "TooLarge", size: 1_234_500_000, limit: 100_000_000 },
  } as const;
  const failed = { path: "Scan.pdf", reason: { _tag: "ServerFailed", status: 500 } } as const;

  test.each([
    {
      language: "en",
      downloading: ["Downloading 40%", "Downloading “Work” to the folder “Notes” on this computer"],
      count: "2 of 5 files",
      offline: ["Offline · 1 to send", "Offline"],
      waits: "1 change hasn’t been sent. It will be once back online. Can’t rename while offline.",
      facts: ["Last synced2 hours ago", "Folder on this computer“Notes”", "Servernotes.example"],
      unsynced: ["Synced · 1 file not synced", "“Work” is synced, except for 1 file"],
      why: "1.2 GB, over the 100 MB limit",
      failing: ["2 files failed to sync", "2 files failed to sync"],
      retry: "Server error, will try again in 10 minutes",
      now: "Try now",
      permission: ["Sync paused: permission needed", "Sync paused: permission needed"],
      allow: "Keep using “Notes”",
    },
    {
      language: "ja",
      downloading: ["ダウンロード中 40%", "「Work」をパソコンのフォルダ「Notes」にダウンロード中"],
      count: "2 / 5 件のファイル",
      offline: ["オフライン · 未送信 1 件", "オフラインです"],
      waits:
        "1 件の変更が未送信です。オンラインに戻ると自動的に送信します。オフラインでは名前を変更できません。",
      facts: ["前回の同期2 時間前", "パソコンのフォルダ「Notes」", "サーバーnotes.example"],
      unsynced: ["同期済み · 未同期 1 件", "「Work」は 1 件のファイルを除いて同期済みです"],
      why: "1.2 GB、上限の 100 MB を超過",
      failing: ["2 件のファイルの同期に失敗", "2 件のファイルの同期に失敗"],
      retry: "サーバーエラー、10 分後に自動的に再試行します",
      now: "今すぐ再試行",
      permission: ["同期を一時停止：許可が必要", "同期を一時停止：許可が必要"],
      allow: "「Notes」を引き続き使う",
    },
  ] as const)("in $language", async ({ language, ...texts }) => {
    await showIn(language);
    expect(await said(view({ syncing: true, download: { done: 2, total: 5 } }))).toEqual(
      texts.downloading,
    );
    expect(textsOf(".sync-details-count")).toEqual([texts.count]);
    expect(await otherLanguageIn()).toEqual([]);

    const twoHoursAgo = new Date(Date.now() - 2.5 * 3_600_000);
    expect(await said(view({ online: false, pending: 1, lastSynced: twoHoursAgo }))).toEqual(
      texts.offline,
    );
    expect(textsOf(".sync-details-note")).toEqual([texts.waits]);
    expect(textsOf(".sync-details-facts > div")).toEqual(texts.facts);
    expect(await otherLanguageIn()).toEqual([]);

    expect(await said(view({ unsynced: [tooLarge] }))).toEqual(texts.unsynced);
    expect(textsOf(".sync-details-reason")).toEqual([texts.why]);
    expect(await otherLanguageIn()).toEqual([]);

    const retryAt = new Date(Date.now() + 9.5 * 60_000);
    const unsynced = [failed, { ...failed, path: "Other.pdf" }];
    expect(await said(view({ unsynced, retryAt, retryNow: nothing }))).toEqual(texts.failing);
    expect(textsOf(".sync-details-reason")).toEqual([texts.retry, texts.retry]);
    await expect.element(button(texts.now)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);

    expect(await said(view({ needsPermission: true }))).toEqual(texts.permission);
    await expect.element(button(texts.allow)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
  });
});

describe("syncing to a folder on this computer", () => {
  test.each([
    {
      language: "en",
      title: "Sync the folder “Notes” with “Work”?",
      counts: "(notes: 1,200, other files: 3)",
      leftOut:
        "Not uploaded: 9 items, among them .git/, .DS_Store. The rules will be written to the folder’s .kushi/ignore.",
      upload: "Upload and sync",
      refused: "Can’t sync “Notes” with “Work”",
      stop: "Stop syncing to the folder “Notes” on this computer?",
      unsent: "Offline, and changes in 1 note haven’t reached the server.",
      anyway: "Stop syncing anyway",
    },
    {
      language: "ja",
      title: "フォルダ「Notes」を「Work」と同期しますか？",
      counts: "ノート 1,200 件とその他のファイル 3 件",
      leftOut:
        "アップロードしないもの：.git/、.DS_Store など 9 項目。ルールはフォルダ内の .kushi/ignore に書き込みます。",
      upload: "アップロードして同期",
      refused: "「Notes」と「Work」は同期できません",
      stop: "パソコンのフォルダ「Notes」との同期を停止しますか？",
      unsent: "オフラインです。1 件のノートの変更がまだサーバーに送信されていません。",
      anyway: "それでも同期を停止",
    },
  ] as const)("starting and stopping it in $language", async ({ language, ...said }) => {
    await showIn(language);
    const handlers = {
      vaultName: "Work",
      onUpload: vi.fn<() => void>(),
      onPickOther: vi.fn<() => void>(),
      onClose: vi.fn<() => void>(),
    };
    const survey = {
      folder: "Notes",
      notes: 1200,
      others: 3,
      hasRules: false,
      leftOut: 9,
      leftOutNames: [".git/", ".DS_Store"],
    };
    await render(
      <LocalCopyFolderDialog picked={{ _tag: "UploadExisting", survey }} {...handlers} />,
    );
    await expect.element(page.getByRole("dialog", { name: said.title })).toBeVisible();
    expect(textsOf(".dialog-text")[0]).toContain(said.counts);
    expect(textsOf(".dialog-text")[1]).toBe(said.leftOut);
    await expect.element(button(said.upload)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);

    unmountAll();
    await render(
      <LocalCopyFolderDialog picked={{ _tag: "NotEmpty", folder: "Notes" }} {...handlers} />,
    );
    await expect.element(page.getByRole("dialog", { name: said.refused })).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);

    unmountAll();
    await render(
      <StopSyncDialog
        folder="Notes"
        vaultName="Work"
        unsent={1}
        next="…"
        onStop={nothing}
        onClose={nothing}
      />,
    );
    await expect.element(page.getByRole("dialog", { name: said.stop })).toBeVisible();
    expect(document.body.textContent).toContain(said.unsent);
    await expect.element(button(said.anyway)).toBeVisible();
    expect(await otherLanguageIn()).toEqual([]);
  });
});
