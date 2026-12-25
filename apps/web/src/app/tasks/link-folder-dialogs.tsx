import { useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  folderNameFor,
  linkedTasksIn,
  mainNoteName,
  mainNotesIn,
  type Task,
} from "@kushi/core/core/tasks/index.ts";
import { folderAtPlace } from "@kushi/core/core/settings/index.ts";
import {
  checkEntryName,
  childPath,
  entriesIn,
  folderOf,
  isNote,
  nameOf,
  nfc,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { FolderIcon } from "../icons.tsx";
import { offReason } from "../settings/off-reason.ts";
import {
  TaskFolderDialog,
  useTaskFolderGone,
  useTaskFolderName,
} from "../settings/task-folders-section.tsx";
import { useReadSettings, useSettingsShown, useVaultSettings } from "../settings/vault-settings.ts";
import { ChoiceDialog, MOST_LISTED } from "../shell/choice-dialog.tsx";
import { DialogOrSheet } from "../shell/dialog-or-sheet.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { PathDialog } from "../vault/path-dialog.tsx";
import { renamingOff, useRemoteStatus } from "../vault/remote-status.ts";
import { problemText } from "../vault/rename-box.tsx";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import type { LinkTarget } from "./link-folder.ts";
import { useTasks } from "./task-store.ts";
import "../styles/tasks.css";

/** What was chosen: the main note (主筆記), and the note to be renamed to be it first, if one was picked. */
export type LinkChoice = LinkTarget & { readonly rename?: NotePath };

type Step =
  | { readonly _tag: "NewFolder" }
  | { readonly _tag: "Where" }
  | { readonly _tag: "Folder" }
  | { readonly _tag: "MainNote"; readonly folder: NotePath };

/**
 * 連結目錄… (Dialog in docs/design-system.md): a new folder with a main note
 * in it, or one there is already, one dialog after the other. Mounted while
 * it is open; closed with nothing chosen, it gives undefined.
 */
export const LinkFolderDialogs = (props: {
  readonly task: Task;
  /** A folder chosen already, which has no main note yet. */
  readonly folder?: NotePath | undefined;
  readonly onEnd: (chosen: LinkChoice | undefined) => void;
}) => {
  const { task, onEnd } = props;
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  const { taskTemplate: template } = useSettingsShown();
  useReadSettings();
  const [step, setStep] = useState<Step>(
    props.folder === undefined ? { _tag: "NewFolder" } : { _tag: "MainNote", folder: props.folder },
  );
  /** What is typed as the new folder's name; undefined until then. */
  const [typed, setTyped] = useState<string>();
  const newFolder = () => setStep({ _tag: "NewFolder" });
  const make = (folder: NotePath) =>
    onEnd({
      mainNote: childPath(folder, mainNoteName),
      make: { template, isNewFolder: step._tag === "NewFolder" },
    });
  switch (step._tag) {
    case "NewFolder":
      return (
        <NewFolderDialog
          task={task}
          typed={typed}
          onType={setTyped}
          onWhere={() => setStep({ _tag: "Where" })}
          onExisting={() => setStep({ _tag: "Folder" })}
          onMake={make}
          onEnd={() => onEnd(undefined)}
        />
      );
    case "Where":
      return <TaskFolderDialog onEnd={newFolder} />;
    case "Folder":
      return (
        <FolderDialog
          task={task}
          onEnd={(folder) => {
            if (folder === undefined) return newFolder();
            const mainNote = mainNotesIn((files ?? []).map(({ path }) => path)).of(folder);
            if (mainNote === undefined) setStep({ _tag: "MainNote", folder });
            else onEnd({ mainNote });
          }}
        />
      );
    case "MainNote":
      return (
        <MainNoteDialog
          folder={step.folder}
          onEnd={(chosen) => {
            if (chosen === undefined) {
              if (props.folder === undefined) newFolder();
              else onEnd(undefined);
            } else if (chosen._tag === "New") make(step.folder);
            else onEnd({ mainNote: childPath(step.folder, mainNoteName), rename: chosen.path });
          }}
        />
      );
    default:
      return unreachable(step);
  }
};

/** The first of them: a new folder, called as the task until it is changed, where the settings say. */
const NewFolderDialog = (props: {
  readonly task: Task;
  readonly typed: string | undefined;
  readonly onType: (name: string) => void;
  readonly onWhere: () => void;
  readonly onExisting: () => void;
  readonly onMake: (folder: NotePath) => void;
  readonly onEnd: () => void;
}) => {
  const { title } = props.task;
  const phone = usePhoneLayout();
  const box = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLFormElement>(null);
  /** Whether the name has the focus, for the other layout to give it to. */
  const typing = useRef(false);
  const ids = useId();
  const settings = useVaultSettings();
  const { taskFolder: where, off } = useSettingsShown();
  const placeName = useTaskFolderName();
  const isGone = useTaskFolderGone();
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree);
  const taken =
    where === undefined ? [] : entriesIn(tree ?? [], folderAtPlace(where)).map(({ name }) => name);
  const name = props.typed ?? folderNameFor(title, taken);
  const checked = checkEntryName(name, taken);
  const problem = checked._tag === "Err" ? problemText(checked.error) : undefined;
  const reason = off === undefined ? undefined : offReason(off);
  const canMake = where !== undefined && !isGone && off === undefined && problem === undefined;
  const make = (
    <button type="submit" className="button button-primary" disabled={!canMake}>
      建立並連結
    </button>
  );
  const existing = (end: (then: () => void) => void) => (
    <button type="button" className="button" onClick={() => end(props.onExisting)}>
      選已有的目錄…
    </button>
  );
  const focusName = () => {
    const element = box.current;
    element?.focus();
    element?.setSelectionRange(element.value.length, element.value.length);
  };
  return (
    <DialogOrSheet
      title={`為「${title}」建立目錄`}
      className="link-folder-dialog"
      // A phone's keyboard comes with the box: only once it is typed in.
      focusOn={() => (phone && !typing.current ? content.current : { focus: focusName })}
      onClose={props.onEnd}
    >
      {(end) => (
        <form
          ref={content}
          className={phone ? "link-folder-sheet" : undefined}
          tabIndex={phone ? -1 : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            if (where !== undefined && canMake)
              end(() => props.onMake(childPath(folderAtPlace(where), name)));
          }}
        >
          <label className="link-folder-label" htmlFor={`${ids}-name`}>
            目錄的名稱
          </label>
          <input
            ref={box}
            id={`${ids}-name`}
            className="text-field"
            value={name}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={problem !== undefined}
            aria-describedby={problem === undefined ? undefined : `${ids}-problem`}
            onChange={(event) => props.onType(event.currentTarget.value)}
            onFocus={() => {
              typing.current = true;
            }}
            onBlur={(event) => {
              // Not as the dialog itself closes.
              if (event.currentTarget.closest("dialog")?.open === true) typing.current = false;
            }}
          />
          {problem !== undefined && (
            <p id={`${ids}-problem`} className="link-folder-problem">
              {problem}
            </p>
          )}
          <p id={`${ids}-where`} className="link-folder-label">
            放在哪裡
          </p>
          <button
            type="button"
            className="link-folder-where"
            disabled={off !== undefined}
            aria-haspopup="dialog"
            aria-labelledby={`${ids}-where ${ids}-folder ${ids}-change`}
            onClick={() => end(props.onWhere)}
          >
            <FolderIcon />
            <span id={`${ids}-folder`}>{placeName ?? "還沒選"}</span>
            <span id={`${ids}-change`} className="link-folder-change">
              {where === undefined ? "選擇…" : "更改…"}
            </span>
          </button>
          {where === undefined && off === undefined && (
            <p className="link-folder-hint">選好之後會記住，之後在設定頁可以更改。</p>
          )}
          {isGone && (
            <p className="link-folder-problem">
              找不到「{where}」，可能被搬走或刪掉了。重新選一個，或把它放回來。
            </p>
          )}
          {reason !== undefined && (
            <div role="alert" className="link-folder-problem">
              <p>{reason}</p>
              {off?._tag !== "NewerSettingsFile" && (
                <button type="button" className="button" onClick={() => void settings.read()}>
                  再試一次
                </button>
              )}
            </div>
          )}
          <p className="dialog-text">
            會在裡面建立主筆記 {mainNoteName}，任務的說明搬進去，接著就打開它。
          </p>
          {phone ? (
            <>
              {make}
              {existing(end)}
            </>
          ) : (
            <div className="dialog-actions link-folder-actions">
              {existing(end)}
              <button type="button" className="button" onClick={() => end(props.onEnd)}>
                取消
              </button>
              {make}
            </div>
          )}
        </form>
      )}
    </DialogOrSheet>
  );
};

/** 選已有的目錄: every folder, but those of other tasks, which say whose they are. */
const FolderDialog = (props: {
  readonly task: Task;
  readonly onEnd: (folder: NotePath | undefined) => void;
}) => {
  const { task } = props;
  const { file } = useTasks();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const linked = useMemo(() => linkedTasksIn(file), [file]);
  return (
    <PathDialog
      open
      kind="目錄"
      title={`「${task.title}」要連結哪個目錄？`}
      choices={(folders ?? []).map((path) => {
        // Two devices may have linked it to two tasks: it is the first one's (ADR 0023).
        const [first] = linked.linkedTo(path);
        const other = first?.id === task.id ? undefined : first;
        const isCurrent = task.folder !== null && nfc(path) === nfc(task.folder);
        return {
          path,
          ...(isCurrent ? { note: "目前的" } : {}),
          ...(other === undefined
            ? {}
            : { note: "已經連結", problem: `「${other.title}」已經連結這個目錄。` }),
        };
      })}
      action="選擇"
      onEnd={(chosen) => props.onEnd(chosen?.path)}
    />
  );
};

type MainNoteChoice =
  | { readonly _tag: "New" }
  | { readonly _tag: "Rename"; readonly path: NotePath };

const NEW_MAIN_NOTE = `建立新的 ${mainNoteName}`;

/** For a folder with no main note: a new one, or a note right in it to be renamed (改名) to be it. */
const MainNoteDialog = (props: {
  readonly folder: NotePath;
  readonly onEnd: (chosen: MainNoteChoice | undefined) => void;
}) => {
  const { folder } = props;
  const remote = useRemoteStatus(useVault());
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  // They say what a new one starts from.
  const { off } = useSettingsShown();
  const notMade = off === undefined ? undefined : (offReason(off) ?? "正在讀取設定…");
  const notes = (files ?? []).flatMap(({ path }) =>
    isNote(path) && nfc(folderOf(path) ?? "") === nfc(folder) ? [path] : [],
  );
  return (
    <ChoiceDialog<MainNoteChoice>
      open
      kind="筆記"
      title={`「${nameOf(folder)}」裡還沒有 ${mainNoteName}`}
      placeholder="輸入筆記名稱篩選"
      find={(query) => {
        const lower = query.trim().toLowerCase();
        const matching = notes.filter((path) =>
          withoutNoteExtension(nameOf(path)).toLowerCase().includes(lower),
        );
        const makesNew = NEW_MAIN_NOTE.toLowerCase().includes(lower);
        return {
          found: [
            ...(makesNew
              ? [
                  {
                    id: "",
                    value: { _tag: "New" as const },
                    shows: NEW_MAIN_NOTE,
                    problem: notMade,
                  },
                ]
              : []),
            ...matching.slice(0, MOST_LISTED).map((path) => ({
              id: path,
              value: { _tag: "Rename" as const, path },
              shows: (
                <span className="choice-dialog-path">{withoutNoteExtension(nameOf(path))}</span>
              ),
              note: `改名成 ${mainNoteName}`,
              problem: renamingOff(remote, path),
            })),
          ],
          total: matching.length + (makesNew ? 1 : 0),
        };
      }}
      action="使用"
      onEnd={(chosen) => props.onEnd(chosen?.value)}
    />
  );
};
