import { useId, useRef, useState, useSyncExternalStore } from "react";
import { nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { FolderIcon } from "../icons.tsx";
import { useToday } from "../tasks/use-today.ts";
import { useDailyNotePlace } from "../vault/daily-note-place.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { Row, Section } from "./setting-rows.tsx";
import { SubfolderChoices } from "./subfolder-choices.tsx";
import { TemplateRow } from "./template-row.tsx";
import { DailyNotesFolderDialog } from "./daily-notes-folder-dialog.tsx";
import { offReason } from "./off-reason.ts";
import { useReadSettings, useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/**
 * 每日筆記, first on the settings page: the folder the daily notes are in,
 * the folders new ones go into below it, the template they start from, and
 * where that has today's.
 * It goes with the vault, so every device has the same.
 */
export const DailyNotesSection = () => {
  const settings = useVaultSettings();
  useReadSettings();
  const { dailyNotesFolder: folder, subfolders, off } = useSettingsShown();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const { clock } = useSaving();
  const today = useToday(clock);
  const place = useDailyNotePlace(today);
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const missing =
    folder !== undefined &&
    !listing.provisional() &&
    folders?.some((each) => nfc(each) === nfc(folder)) === false
      ? folder
      : undefined;
  const reason = off === undefined ? undefined : offReason(off);
  const set = (chosen: NotePath | undefined) => void settings.setDailyNotesFolder(chosen);
  return (
    <Section name="每日筆記" description="跟著筆記庫，每台裝置都一樣。">
      <Row
        name="目錄"
        nameId={`${ids}-name`}
        description="新的每日筆記放在這裡。底下每一層裡，檔名是日期（2026-12-23.md）的舊筆記也都認得。"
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
      <Row
        name="子目錄"
        nameId={`${ids}-subfolders`}
        description="只影響之後新建的筆記，已經有的不會搬動。"
      >
        <SubfolderChoices
          labelledBy={`${ids}-subfolders`}
          folder={folder}
          day={today}
          chosen={subfolders}
          disabled={off !== undefined}
          onChoose={(chosen) => void settings.setSubfolders(chosen)}
        />
      </Row>
      <TemplateRow />
      {(place._tag === "There" || place._tag === "NotMade") && (
        <p className="settings-outcome">
          {place._tag === "There" ? "今天的筆記在 " : "今天的筆記會是 "}
          <strong>{place.path}</strong>
        </p>
      )}
      {choosing && <DailyNotesFolderDialog onEnd={() => setChoosing(false)} />}
    </Section>
  );
};
