import { useId, useRef, useState, useSyncExternalStore } from "react";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { FolderIcon } from "../icons.tsx";
import { FolderDialog } from "../vault/folder-dialog.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { Row, Section } from "./setting-rows.tsx";
import { type SettingsOff, useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/** Why the settings cannot be read or changed, in words; undefined while they are still being read. */
const offReason = (off: SettingsOff): string | undefined =>
  match(off, {
    NotRead: () => undefined,
    ReadFailed: () => "沒辦法讀取設定。",
    NewerSettingsFile: () =>
      "這裡的設定是較新版本的 Kushi 存的，這個版本不能用，也不會改動它。更新 Kushi 之後就能用。",
    UnreadableSettingsFile: ({ problem }) => {
      const what =
        problem._tag === "NotJson"
          ? "不是完整的 JSON"
          : `格式不對${problem.where === "" ? "" : `（${problem.where}）`}`;
      return `讀不懂設定檔「${settingsPath}」：${what}。Kushi 不會改動它，修好之後再試一次。`;
    },
  });

/** Whether two paths are the same however their letters are written: a Mac may list が as two. */
const sameName = (a: NotePath, b: NotePath): boolean => a.normalize("NFC") === b.normalize("NFC");

/**
 * 每日筆記, first on the settings page: the folder the daily notes are in.
 * It goes with the vault, so every device has the same.
 */
export const DailyNotesSection = () => {
  const settings = useVaultSettings();
  const { dailyNotesFolder: folder, off } = useSettingsShown();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const missing =
    folder !== undefined && folders?.some((each) => sameName(each, folder)) === false
      ? folder
      : undefined;
  const reason = off === undefined ? undefined : offReason(off);
  const set = (chosen: NotePath | undefined) => void settings.setDailyNotesFolder(chosen);
  return (
    <Section name="每日筆記" description="跟著筆記庫，每台裝置都一樣。">
      <Row
        name="目錄"
        nameId={`${ids}-name`}
        description="底下每一層裡，檔名是日期（2026-12-23.md）的筆記就是那天的每日筆記。"
      >
        <button
          ref={box}
          type="button"
          className="settings-box"
          disabled={off !== undefined}
          aria-haspopup="dialog"
          aria-labelledby={`${ids}-name ${ids}-value ${ids}-change`}
          aria-describedby={
            missing !== undefined || reason !== undefined ? `${ids}-problem` : undefined
          }
          onClick={() => setChoosing(true)}
        >
          <FolderIcon />
          <span id={`${ids}-value`} className="settings-box-value">
            {off !== undefined ? "" : (folder ?? "還沒選")}
          </span>
          <span id={`${ids}-change`} className="settings-box-action">
            {folder === undefined ? "選擇…" : "更改…"}
          </span>
        </button>
        {missing !== undefined && (
          <p id={`${ids}-problem`} className="settings-problem">
            找不到「{missing}」，可能被搬走或刪掉了。重新選一個，或把它放回來。
          </p>
        )}
        {reason !== undefined && (
          <div role="alert" className="settings-problem">
            <p id={`${ids}-problem`}>{reason}</p>
            {off?._tag !== "NewerSettingsFile" && (
              <button type="button" className="button" onClick={() => void settings.read()}>
                再試一次
              </button>
            )}
          </div>
        )}
        {folder !== undefined && (
          <button
            type="button"
            className="settings-let-go"
            onClick={() => {
              // This button goes with the folder.
              box.current?.focus();
              set(undefined);
            }}
          >
            不用每日筆記
          </button>
        )}
      </Row>
      {choosing && (
        <FolderDialog
          open
          title="每日筆記放在哪個目錄？"
          choices={(folders ?? []).map((each) => ({
            folder: each,
            ...(folder !== undefined && sameName(each, folder) ? { note: "目前的" } : {}),
          }))}
          action="選擇"
          onEnd={(chosen) => {
            setChoosing(false);
            if (chosen !== undefined) set(chosen.folder);
          }}
        />
      )}
    </Section>
  );
};
