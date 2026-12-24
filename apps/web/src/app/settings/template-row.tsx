import { useId, useRef, useState, useSyncExternalStore } from "react";
import { dayNamed } from "@kushi/core/core/daily-notes/index.ts";
import {
  folderOf,
  isNote,
  nameOf,
  nfc,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { NoteIcon } from "../icons.tsx";
import { PathDialog } from "../vault/path-dialog.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { Row } from "./setting-rows.tsx";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

/** Chooses the template (範本) from the vault's notes, and sets it. It opens as it mounts. */
const TemplateDialog = (props: { readonly onEnd: () => void }) => {
  const settings = useVaultSettings();
  const { template } = useSettingsShown();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  const notes = (files ?? []).flatMap(({ path }) => (isNote(path) ? [path] : []));
  // The notes of days are many, and the last to be looked for here.
  const ofDays = notes.filter((path) => dayNamed(path) !== undefined);
  const others = notes.filter((path) => dayNamed(path) === undefined);
  return (
    <PathDialog
      open
      kind="筆記"
      title="新的每日筆記從哪篇筆記開始？"
      choices={[...others, ...ofDays].map((path) => ({
        path,
        ...(template !== undefined && nfc(path) === nfc(template) ? { note: "目前的" } : {}),
      }))}
      action="選擇"
      onEnd={(chosen) => {
        props.onEnd();
        if (chosen?.path !== undefined) void settings.setTemplate(chosen.path);
      }}
    />
  );
};

/** The note `path`, by its name, and the folder it is in below. */
const Shown = (props: { readonly path: NotePath }) => {
  const folder = folderOf(props.path);
  return (
    <>
      <span>{withoutNoteExtension(nameOf(props.path))}</span>
      {folder !== undefined && <span className="settings-box-folder">{folder}</span>}
    </>
  );
};

/** 範本 on the settings page: the note new daily notes start from. */
export const TemplateRow = () => {
  const settings = useVaultSettings();
  const { template, off } = useSettingsShown();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const missing =
    template !== undefined &&
    !listing.provisional() &&
    files?.targets.some(({ path }) => nfc(path) === nfc(template)) === false;
  return (
    <Row
      name="範本"
      nameId={`${ids}-name`}
      description="建立時複製這篇筆記的內容，{{date}} 會換成那天的日期。"
    >
      <button
        ref={box}
        type="button"
        className="settings-box"
        disabled={off !== undefined}
        aria-haspopup="dialog"
        aria-labelledby={`${ids}-name ${ids}-value ${ids}-change`}
        aria-describedby={missing ? `${ids}-problem` : undefined}
        onClick={() => setChoosing(true)}
      >
        <NoteIcon />
        <span id={`${ids}-value`} className="settings-box-value">
          {template !== undefined ? (
            <Shown path={template} />
          ) : off === undefined ? (
            "不用範本，從空白開始"
          ) : (
            ""
          )}
        </span>
        <span id={`${ids}-change`} className="settings-box-action">
          {template === undefined ? "選擇…" : "更改…"}
        </span>
      </button>
      {missing && (
        <p id={`${ids}-problem`} className="settings-problem">
          找不到「{withoutNoteExtension(template)}
          」，可能被搬走或刪掉了，新的筆記會從空白開始。重新選一篇，或把它放回來。
        </p>
      )}
      {template !== undefined && (
        <button
          type="button"
          className="settings-let-go"
          onClick={() => {
            // This button goes with the template.
            box.current?.focus();
            void settings.setTemplate(undefined);
          }}
        >
          不用範本
        </button>
      )}
      {choosing && <TemplateDialog onEnd={() => setChoosing(false)} />}
    </Row>
  );
};
