import { useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  folderNameFor,
  linkedTasksIn,
  mainNoteName,
  type Task,
  taskName,
} from "@kushi/core/core/tasks/index.ts";
import { folderAtPlace, type FolderPlace, VAULT_TOP } from "@kushi/core/core/settings/index.ts";
import {
  checkEntryName,
  childPath,
  entriesIn,
  nfc,
  type NotePath,
} from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import type { LinkChoice } from "@kushi/core/workflows/tasks/link-folder.ts";
import { FolderIcon } from "../icons.tsx";
import { NewFolderIcon } from "../menu-icons.tsx";
import { offReason } from "../settings/off-reason.ts";
import { placeName, usePlaceGone } from "../settings/task-folders-section.tsx";
import { useReadSettings, useSettingsShown, useVaultSettings } from "../settings/vault-settings.ts";
import { choiceDialogMessages } from "../shell/choice-dialog.messages.ts";
import { ChoiceDialog } from "../shell/choice-dialog.tsx";
import { DialogOrSheet } from "../shell/dialog-or-sheet.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { findPaths, type PathChoice, PathDialog } from "../vault/path-dialog.tsx";
import { problemText } from "../vault/rename-box.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { useTasks } from "./task-store.ts";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";
import { fileNameMessages } from "../vault/file-names.messages.ts";

type Step = "folder" | "newFolder" | "where";

/**
 * 連結目錄… (Dialog in docs/design-system.md), one dialog after the other:
 * which folder, and for a new one what it is called, and where it goes.
 * Mounted while it is open; closed with nothing chosen, it gives undefined.
 */
export const LinkFolderDialogs = (props: {
  readonly task: Task;
  readonly onEnd: (chosen: LinkChoice | undefined) => void;
}) => {
  const { task, onEnd } = props;
  const settings = useVaultSettings();
  const { taskFolder, taskTemplate: template } = useSettingsShown();
  useReadSettings();
  const [step, setStep] = useState<Step>("folder");
  /** What is typed as the new folder's name; undefined until then. */
  const [typed, setTyped] = useState<string>();
  /** Where the new folder goes this time; undefined for where the settings say. */
  const [chosenWhere, setChosenWhere] = useState<FolderPlace>();
  const where = chosenWhere ?? taskFolder;
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree);
  const taken =
    where === undefined ? [] : entriesIn(tree ?? [], folderAtPlace(where)).map(({ name }) => name);
  const offered = folderNameFor(taskName(task), taken, t(fileNameMessages.untitled));
  const name = typed ?? offered;
  const make = (folder: NotePath, isNewFolder: boolean) =>
    onEnd({ mainNote: childPath(folder, mainNoteName), make: { template, isNewFolder } });
  switch (step) {
    case "folder":
      return (
        <FolderDialog
          task={task}
          onNew={() => setStep("newFolder")}
          onFolder={(folder, mainNote) => {
            if (mainNote === undefined) make(folder, false);
            else onEnd({ mainNote });
          }}
          onEnd={() => onEnd(undefined)}
        />
      );
    case "newFolder":
      return (
        <NewFolderDialog
          task={task}
          name={name}
          taken={taken}
          where={where}
          onType={setTyped}
          onWhere={() => setStep("where")}
          onMake={(folder) => make(folder, true)}
          onBack={() => setStep("folder")}
        />
      );
    case "where":
      return (
        <WhereDialog
          name={name.trim() === "" ? offered : name}
          onChoose={(place) => {
            setChosenWhere(place);
            // The first one is for the tasks after this one too.
            if (taskFolder === undefined) void settings.setTaskFolder(place);
          }}
          onEnd={() => setStep("newFolder")}
        />
      );
    default:
      return unreachable(step);
  }
};

/** The first step: a new folder, or one there is, but those of other tasks, which say whose they are. */
const FolderDialog = (props: {
  readonly task: Task;
  readonly onNew: () => void;
  /** With the main note the folder has, if it has one. */
  readonly onFolder: (folder: NotePath, mainNote: NotePath | undefined) => void;
  readonly onEnd: () => void;
}) => {
  const { task } = props;
  const { file } = useTasks();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const mainNotes = useSyncExternalStore(listing.subscribe, listing.mainNotes);
  const linked = useMemo(() => linkedTasksIn(file), [file]);
  // They say what a new main note starts from.
  const { off } = useSettingsShown();
  const notMade =
    off === undefined ? undefined : (offReason(off) ?? t(taskFoldersMessages.readingSettings));
  const choices = (folders ?? []).map((path): PathChoice => {
    // Two devices may have linked it to two tasks: it is the first one's (ADR 0023).
    const [first] = linked.linkedTo(path);
    if (first !== undefined && first.id !== task.id) {
      return {
        path,
        note: t(taskFoldersMessages.alreadyLinked),
        problem: t(taskFoldersMessages.linkedTo, { title: taskName(first) }),
      };
    }
    const isCurrent = task.folder !== null && nfc(path) === nfc(task.folder);
    return {
      path,
      ...(isCurrent ? { note: t(taskFoldersMessages.current) } : {}),
      ...(notMade !== undefined && mainNotes.of(path) === undefined ? { problem: notMade } : {}),
    };
  });
  return (
    <ChoiceDialog<PathChoice | "new">
      open
      kind="folder"
      title={t(taskFoldersMessages.whichFolder, { title: taskName(task) })}
      placeholder={t(choiceDialogMessages.typeFolder)}
      always={{
        // No path starts so.
        id: "/new",
        value: "new",
        shows: (
          <>
            <NewFolderIcon />
            <span>{t(taskFoldersMessages.newFolder)}</span>
          </>
        ),
        action: t(taskFoldersMessages.next),
      }}
      about={t(taskFoldersMessages.existingAbout, { file: mainNoteName })}
      find={findPaths(choices, "folder", <FolderIcon />)}
      action={t(taskFoldersMessages.linkIt)}
      onEnd={(chosen) => {
        if (chosen?.value === "new") props.onNew();
        else if (chosen?.value.path === undefined) props.onEnd();
        else props.onFolder(chosen.value.path, mainNotes.of(chosen.value.path));
      }}
    />
  );
};

/** The third step: where the new folder goes, this time, or from now on while the settings do not say. */
const WhereDialog = (props: {
  /** What the new folder is called. */
  readonly name: string;
  readonly onChoose: (place: FolderPlace) => void;
  /** It closed, whether one was chosen or not. */
  readonly onEnd: () => void;
}) => {
  const { taskFolder } = useSettingsShown();
  const listing = useVaultListing();
  const folders = useSyncExternalStore(listing.subscribe, listing.folders);
  const top: PathChoice = {
    path: undefined,
    note: taskFolder === VAULT_TOP ? t(taskFoldersMessages.topIsDefault) : placeName(VAULT_TOP),
  };
  return (
    <PathDialog
      open
      kind="folder"
      title={t(taskFoldersMessages.whereQuestion, { name: props.name })}
      about={t(
        taskFolder === undefined
          ? taskFoldersMessages.whereAboutFirst
          : taskFoldersMessages.whereAbout,
      )}
      icon={<FolderIcon />}
      choices={[
        top,
        ...(folders ?? []).map((path) => ({
          path,
          ...(taskFolder !== undefined && nfc(path) === nfc(taskFolder)
            ? { note: t(taskFoldersMessages.isDefault) }
            : {}),
        })),
      ]}
      action={t(taskFoldersMessages.createHere)}
      leave={t(taskFoldersMessages.back)}
      onEnd={(chosen) => {
        if (chosen !== undefined) props.onChoose(chosen.path ?? VAULT_TOP);
        props.onEnd();
      }}
    />
  );
};

/** The second step: a new folder, called as the task until it is changed. */
const NewFolderDialog = (props: {
  readonly task: Task;
  readonly name: string;
  /** What is called something already where it goes. */
  readonly taken: readonly string[];
  /** Undefined while that is to be chosen, or not known. */
  readonly where: FolderPlace | undefined;
  readonly onType: (name: string) => void;
  readonly onWhere: () => void;
  readonly onMake: (folder: NotePath) => void;
  readonly onBack: () => void;
}) => {
  const { name, where } = props;
  const title = taskName(props.task);
  const phone = usePhoneLayout();
  const box = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLFormElement>(null);
  /** Whether the name has the focus, for the other layout to give it to. */
  const typing = useRef(false);
  const ids = useId();
  const settings = useVaultSettings();
  const { taskFolder, off } = useSettingsShown();
  const isGone = usePlaceGone(where);
  const isElsewhere =
    where !== undefined && taskFolder !== undefined && nfc(where) !== nfc(taskFolder);
  const checked = checkEntryName(name, props.taken);
  const problem = checked._tag === "Err" ? problemText(checked.error) : undefined;
  const reason = off === undefined ? undefined : offReason(off);
  const canMake = where !== undefined && !isGone && off === undefined && problem === undefined;
  const make = (
    <button type="submit" className="button button-primary" disabled={!canMake}>
      {t(taskFoldersMessages.make)}
    </button>
  );
  const back = (end: (then: () => void) => void) => (
    <button type="button" className="button" onClick={() => end(props.onBack)}>
      {t(taskFoldersMessages.back)}
    </button>
  );
  const focusName = () => {
    const element = box.current;
    element?.focus();
    element?.setSelectionRange(element.value.length, element.value.length);
  };
  return (
    <DialogOrSheet
      title={t(taskFoldersMessages.newTitle, { title })}
      className="link-folder-dialog"
      // A phone's keyboard comes with the box: only once it is typed in.
      focusOn={() => (phone && !typing.current ? content.current : { focus: focusName })}
      onClose={props.onBack}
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
            {t(taskFoldersMessages.name)}
          </label>
          <input
            ref={box}
            id={`${ids}-name`}
            className="text-field"
            value={name}
            spellCheck={false}
            autoComplete="off"
            data-1p-ignore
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
            {t(taskFoldersMessages.where)}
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
            <span id={`${ids}-folder`}>
              {where === undefined ? t(taskFoldersMessages.notChosen) : placeName(where)}
            </span>
            <span id={`${ids}-change`} className="link-folder-change">
              {t(
                where === undefined
                  ? taskFoldersMessages.chooseWhere
                  : taskFoldersMessages.changeWhere,
              )}
            </span>
          </button>
          {where === undefined && off === undefined && (
            <p className="link-folder-hint">{t(taskFoldersMessages.remembered)}</p>
          )}
          {isElsewhere && (
            <p className="link-folder-hint">
              {t(taskFoldersMessages.onlyThisTime, { folder: placeName(taskFolder) })}
            </p>
          )}
          {isGone && (
            <p className="link-folder-problem">
              {t(taskFoldersMessages.whereGone, { folder: where ?? "" })}
            </p>
          )}
          {reason !== undefined && (
            <div role="alert" className="link-folder-problem">
              <p>{reason}</p>
              {off?._tag !== "NewerSettingsFile" && (
                <button type="button" className="button" onClick={() => void settings.read()}>
                  {t(commonMessages.tryAgain)}
                </button>
              )}
            </div>
          )}
          {where !== undefined && <WillCreate where={where} name={name} />}
          {phone ? (
            <>
              {make}
              {back(end)}
            </>
          ) : (
            <div className="dialog-actions">
              {back(end)}
              {make}
            </div>
          )}
        </form>
      )}
    </DialogOrSheet>
  );
};

/** What pressing 建立並連結 makes, in the folder it goes in, as a small tree. */
const WillCreate = (props: { readonly where: FolderPlace; readonly name: string }) => {
  const id = useId();
  return (
    <>
      <p id={id} className="link-folder-label">
        {t(taskFoldersMessages.willCreate)}
      </p>
      <ul className="link-folder-preview" aria-labelledby={id}>
        <li>
          <FolderIcon />
          <span>{placeName(props.where)}</span>
        </li>
        <li>
          <NewFolderIcon />
          <span>{props.name}</span>
          <span className="link-folder-new">{t(taskFoldersMessages.isNew)}</span>
        </li>
        <li>
          <span>{mainNoteName}</span>
        </li>
      </ul>
    </>
  );
};
