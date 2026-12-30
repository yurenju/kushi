// The app signed in to a Kushi server that publishes (發布), for the tests of
// that. The repo, the site and the notes are made up.
import { emptySettingsFile, writeSettingsFile } from "@kushi/core/core/settings/index.ts";
import { noPublishing, type PublishingSettings } from "@kushi/core/core/publishing/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { decodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import type { SizeLimits } from "@kushi/core/sync/index.ts";
import { expect } from "vitest";
import { type Locator, page } from "vitest/browser";
import { type FakeKushiServer, fakeKushiServer } from "../../adapters/fake-kushi-server.ts";
import { type FakePublishing, fakePublishing } from "../../adapters/fake-publishing.ts";

export const REPO = "example-user/site";
export const NOTE = "寫作/貓.md";
export const PLACE = "src/posts/2026/2026-12-23_cat/content.md";
export const ADDRESS = "https://blog.example/posts/2026-12-23_cat";

/** All that there is to set, with one property of each kind. */
export const SET_UP: PublishingSettings = {
  ...noPublishing,
  repo: REPO,
  branch: "main",
  path: "src/posts/{year}/{date}_{name}/content.md",
  url: "https://blog.example/posts/{date}_{name}",
  properties: [
    { name: "title", from: "typed", value: "{title}", optional: false, list: false, unknown: {} },
    { name: "date", from: "auto", value: "{date}", list: false, unknown: {} },
    { name: "categories", from: "choice", options: ["tech", "life"], list: true, unknown: {} },
  ],
};

/** A server that publishes, its vault (筆記庫) with these files, set up as `settings` says. */
export const publishingServer = (
  files: Readonly<Record<string, string>>,
  {
    settings = SET_UP,
    token = { repo: REPO },
    limits,
  }: {
    readonly settings?: PublishingSettings;
    readonly token?: { readonly repo: string } | null;
    readonly limits?: SizeLimits;
  } = {},
): { readonly server: FakeKushiServer; readonly publishing: FakePublishing } => {
  const server = fakeKushiServer({
    ...(limits === undefined ? {} : { limits }),
    vaults: {
      筆記庫: {
        files: {
          ".kushi/settings.json": writeSettingsFile({ ...emptySettingsFile, publishing: settings }),
          ...files,
        },
      },
    },
  });
  const publishing = fakePublishing(token ?? undefined);
  server.givePublishing(publishing);
  return { server, publishing };
};

/** Chooses `item` in the open note's ⋯. */
export const chooseInMenu = async (item: string): Promise<void> => {
  await page.getByRole("button", { name: "這篇筆記的選單" }).click();
  await page.getByRole("menuitem", { name: item }).click();
};

/** The screen that shows what will be public. */
export const publishScreen = () => page.getByRole("dialog", { name: "發布到 blog.example" });

/** The one notice of the app. */
export const notice = () => page.getByRole("status", { name: "通知" });

/** The text of the file at `path` of the vault, as the server has it. */
export const textOn = async (server: FakeKushiServer, path: string): Promise<string> => {
  const read = await server.vault("筆記庫").read(notePath(path));
  const text = read._tag === "Ok" ? decodeUtf8(read.value.content) : panic("no such file");
  return text._tag === "Ok" ? text.value : panic("no text");
};

/** Waits until `where` has `text` in it. */
export const says = (where: Locator, text: string) =>
  expect.poll(() => where.query()?.textContent ?? "", { timeout: 5000 }).toContain(text);
