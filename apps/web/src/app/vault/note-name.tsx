import {
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import {
  checkEntryName,
  childPath,
  type CreateFolderError,
  entriesIn,
  folderOf,
  matchKey,
  type MoveError,
  nameOf,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { useIsReading } from "../shell/reading.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { NameField, selectIn } from "./name-field.tsx";
import { useNotices } from "../notice/notices.ts";
import { useComingBack } from "./coming-back.ts";
import { type NotMovedSaid, useMoveEntry } from "./moving.ts";
import { useShownPath } from "./moves.ts";
import { showRenamingOff, useWhyRenamingOff } from "./remote-status.ts";
import { problemText } from "./rename-box.tsx";
import { usePaneSelf } from "../panes/panes.tsx";
import { useSaving } from "./saving-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { namingMessages } from "./naming.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What the note's editor and the app can ask of the note name, or of the title over it. */
export type NoteNameHandle = {
  /**
   * Focuses the note name, the caret at its end: ↑ from the note's first
   * row. Returns whether it took the focus: while renaming is off
   * (`renamingOff`) it cannot be edited, and does not.
   */
  readonly focusAtEnd: () => boolean;
};

/**
 * The note name (GLOSSARY: 筆記名稱) at the top of the text column: the
 * note's file name without `.md`. It is not part of the note's text, so it
 * is never written to the file and undo does not reach it.
 *
 * Changing it renames the note, the way the file tree's 改名 does (links
 * rewritten, ADR 0009). Enter or leaving it renames; Enter, ↓ and Esc then
 * put the caret at the start of the note's text, Esc leaving the name as it
 * was. A name it cannot take is said under it as it is typed; Enter then
 * does nothing, and leaving it leaves the name as it was. A name found taken
 * only by the move (made outside Kushi since the vault was listed) is said
 * the same way; a note found gone says so as coming back to Kushi does.
 * While renaming is off (`renamingOff`), as offline on a remote vault, it
 * cannot be changed (ADR 0011).
 *
 * While the note is read (閱讀), a tap on it does nothing; 改名 is how it is changed.
 *
 * Under a title of the note's own (`NoteTitle`), it is a small line that says
 * the whole file name, of which `.md` is not typed in.
 */
export const NoteName = (props: {
  readonly path: NotePath;
  /** The day of the week a daily note is of, said beside its name. */
  readonly weekday?: string | undefined;
  /**
   * The note's own title, which it is under; undefined where the name is what
   * the note is called. A title that is the same name leaves it out, until
   * it is to be edited (改檔名…).
   */
  readonly title?: string | undefined;
  readonly ref?: RefObject<NoteNameHandle | null> | undefined;
}) => {
  const { path, title } = props;
  const shownPath = useShownPath();
  /** The path it is being renamed from here: what was typed is on screen, and stays until that ends. */
  const [renamedFrom, setRenamedFrom] = useState<NotePath | undefined>(undefined);
  const isOurs = renamedFrom === path;
  const name = withoutNoteExtension(nameOf(isOurs ? path : shownPath(path)));
  const field = useRef<HTMLSpanElement>(null);
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const messageId = useId();
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree);
  const moveEntry = useMoveEntry();
  const whyOff = useWhyRenamingOff()(path);
  const off = isOurs ? undefined : whyOff;
  const notices = useNotices();
  const comingBack = useComingBack();
  const { openNotes } = useSaving();
  const pane = usePaneSelf();
  const [typed, setTyped] = useState(name);
  /** A rename is under way: what ends it decides what the name shows. */
  const renaming = useRef(false);
  /** Whether it is there only to be edited, saying what the title does. */
  const [isAsked, setAsked] = useState(false);
  const isRead = useIsReading() && !isAsked;
  const isLeftOut = title !== undefined && !isAsked && matchKey(title) === matchKey(name);

  const others = entriesIn(tree ?? [], folderOf(path))
    .filter((entry) => entry.path !== path)
    .map((entry) => entry.name);
  /** What is wrong with `wanted` as the note's new name, if anything; undefined when unchanged. */
  const checkName = (wanted: string) =>
    wanted === name
      ? undefined
      : // A blank name is said as one, not as a name starting with the extension's dot.
        checkEntryName(wanted.trim() === "" ? wanted : `${wanted}.md`, others);
  const checked = checkName(typed);
  const problem = checked?._tag === "Err" ? checked.error : undefined;

  // The text is the browser's to edit: React never redraws it. Set only when
  // it differs: setting it replaces the text, and the selection in it with it
  // (strict mode runs this again after the name was selected to be typed).
  useLayoutEffect(() => {
    if (field.current !== null && field.current.textContent !== name) {
      field.current.textContent = name;
    }
    // Not before the new name is here: leaving the field for the text, as a
    // rename ends, would rename it once more from the old one.
    renaming.current = false;
  }, [name]);
  // Renamed, here or elsewhere: what was typed before is of the name it had.
  const [named, setNamed] = useState(name);
  if (named !== name) {
    setNamed(name);
    setTyped(name);
  }

  useImperativeHandle(
    props.ref,
    () => ({
      focusAtEnd: () => {
        if (field.current === null || off !== undefined) return false;
        field.current.focus();
        selectIn(field.current, false);
        return true;
      },
    }),
    [off],
  );

  // 改名, and a note just created to be named, edit the name, all of it selected (`OpenNotes.editName`).
  useEffect(
    () =>
      openNotes.addNameEditor(path, {
        of: "name",
        inUse: pane.inUse,
        edit: () => {
          // Not there, it cannot take the focus.
          flushSync(() => setAsked(true));
          if (field.current === null) return;
          // As it opens, asked for in an effect, that is drawn only later.
          field.current.contentEditable = "plaintext-only";
          field.current.focus();
          selectIn(field.current, true);
        },
      }),
    [openNotes, path, pane],
  );

  /** Back to the name as it is. */
  const revert = () => {
    if (field.current !== null) field.current.textContent = name;
    setTyped(name);
  };

  const toText = (at = path) => openNotes.get(at)?.inPane(pane.id)?.focusAtStart();

  /** Ends editing the name: by Enter (or ↓), or by leaving it. */
  const end = (by: "enter" | "leaving") => {
    if (by === "leaving") setAsked(false);
    if (renaming.current) return;
    // What the name holds now: a blur right after a key may come before React has it.
    const now = field.current?.textContent ?? name;
    // Emptied, it goes back to the name; only spaces is a name it cannot take.
    if (now === name || now === "") {
      revert();
      if (by === "enter") toText();
      return;
    }
    if (checkName(now)?._tag === "Err") {
      if (by === "leaving") revert();
      return;
    }
    renaming.current = true;
    setRenamedFrom(path);
    const to = childPath(folderOf(path), `${now}.md`);
    const onMoved = () => {
      // Unless the person went elsewhere meanwhile: something may be being written there.
      if (by === "enter" && document.activeElement === field.current) toText(to);
    };
    const onNotMoved = (error: CreateFolderError | MoveError): NotMovedSaid => {
      renaming.current = false;
      return match(error, {
        // Taken outside Kushi: the listing has it now, so the name says so.
        AlreadyExists: () => {
          if (by === "leaving") revert();
          return "said";
        },
        // Gone outside Kushi: said as coming back says it, with 存回原處.
        FileNotFound: () => {
          revert();
          void comingBack.run();
          return "said";
        },
        ChangedOutside: () => {
          revert();
          return "showNotice";
        },
        VaultAccessFailed: () => {
          revert();
          return "showNotice";
        },
      });
    };
    void moveEntry(path, to, { onMoved, onNotMoved }).then(() =>
      // Another may be under way by now, from the name this one gave.
      setRenamedFrom((last) => (last === path ? undefined : last)),
    );
  };

  const isBeside = (pressed: EventTarget) =>
    !(pressed instanceof Node && field.current?.contains(pressed) === true);

  const nameField = (
    <NameField
      ref={field}
      path={path}
      label={t(title === undefined ? namingMessages.noteName : namingMessages.fileName)}
      onPressedOff={
        isRead ? () => {} : off === undefined ? undefined : () => showRenamingOff(notices, off)
      }
      problemId={problem === undefined ? undefined : messageId}
      onTyped={setTyped}
      onEnd={end}
      onEscape={() => {
        revert();
        toText();
      }}
    />
  );
  return (
    <>
      {title === undefined ? (
        <div className="note-name-line">
          <h1 ref={heading} className="note-name">
            {nameField}
          </h1>
          {props.weekday !== undefined && (
            <span className="note-name-weekday">{props.weekday}</span>
          )}
        </div>
      ) : (
        // Its `.md` and the room around it are the field's too, which only the name is in.
        <p
          className="note-file-name"
          hidden={isLeftOut}
          onMouseDown={(event) => {
            // It keeps the focus: losing it would end the renaming.
            if (isBeside(event.target)) event.preventDefault();
          }}
          onClick={(event) => {
            if (isRead || !isBeside(event.target) || field.current === null) return;
            if (off !== undefined) showRenamingOff(notices, off);
            else {
              field.current.focus();
              selectIn(field.current, false);
            }
          }}
        >
          <span className="note-file-name-text">
            {nameField}
            {nameOf(path).slice(withoutNoteExtension(nameOf(path)).length)}
          </span>
        </p>
      )}
      {problem !== undefined && (
        <p id={messageId} className="note-name-problem">
          {problemText(problem)}
        </p>
      )}
    </>
  );
};
