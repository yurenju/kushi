import {
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { cleanNoteTitle, type TitleEdit } from "@kushi/core/editor/core/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { usePaneSelf } from "../panes/panes.tsx";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { useIsReading } from "../shell/reading.ts";
import { NameField, selectIn } from "./name-field.tsx";
import { namingMessages } from "./naming.messages.ts";
import type { NoteNameHandle } from "./note-name.tsx";
import { useSaving } from "./saving-context.ts";

/** Shows `text` in `element`, the caret at its end if it was in it. */
const showIn = (element: HTMLElement | null, text: string) => {
  if (element === null || element.textContent === text) return;
  element.textContent = text;
  if (document.activeElement === element) selectIn(element, false);
};

/**
 * The title of a note (GLOSSARY: 筆記標題) at the top of the text column,
 * where it is the note's own property `title`. Typing in it is typing in the
 * note: the property says it at once, it is saved with the text, offline
 * too, and undoing in the text takes it back in one step. The file keeps its
 * name, which is under it (`NoteName`).
 *
 * Enter, ↓ and Esc put the caret at the start of the note's text, Esc with
 * the title as it was. Emptied, it is as it was too: a title is not taken
 * out here.
 */
export const NoteTitle = (props: {
  readonly path: NotePath;
  readonly title: string;
  readonly ref?: RefObject<NoteNameHandle | null> | undefined;
}) => {
  const { path, title } = props;
  const field = useRef<HTMLSpanElement>(null);
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const { openNotes } = useSaving();
  const pane = usePaneSelf();
  /** Whether it was asked for, which has it typed in while the note is read (閱讀) too. */
  const [isAsked, setAsked] = useState(false);
  const isRead = useIsReading() && !isAsked;
  /** The title being typed: what it was, and what the note was last given to say. */
  const typing = useRef<
    { readonly edit: TitleEdit; readonly was: string; readonly said: string } | undefined
  >(undefined);

  /** The title the field has, but for what is being composed in it. */
  const shown = useRef(title);
  /** Whether an input method is composing in the field. */
  const isComposing = useRef(false);
  const showTitle = useCallback((text: string) => {
    shown.current = text;
    showIn(field.current, text);
  }, []);

  /** Nothing more is typed: what the note says now is shown as it says it. */
  const over = () => {
    typing.current?.edit.end();
    typing.current = undefined;
    isComposing.current = false;
    showTitle(openNotes.get(path)?.title() ?? title);
  };

  useLayoutEffect(() => {
    if (typing.current?.said === title) return;
    // Changed elsewhere, that is what it is now: what was typed here was before that.
    typing.current?.edit.end();
    typing.current = undefined;
    // Taken from under an input method, its text would be lost: once it is done, `onTyped` sees to it.
    if (!isComposing.current) showTitle(title);
  }, [title, showTitle]);
  // The note has it by now: what is typed next is not of this one.
  useEffect(() => () => typing.current?.edit.end(), []);

  useImperativeHandle(
    props.ref,
    () => ({
      focusAtEnd: () => {
        if (field.current === null) return false;
        field.current.focus();
        selectIn(field.current, false);
        return true;
      },
    }),
    [],
  );

  // 修改標題 edits it, all of it selected (`OpenNotes.editTitle`).
  useEffect(
    () =>
      openNotes.addNameEditor(path, {
        of: "title",
        inUse: pane.inUse,
        edit: () => {
          flushSync(() => setAsked(true));
          if (field.current === null) return;
          field.current.focus();
          selectIn(field.current, true);
        },
      }),
    [openNotes, path, pane],
  );

  const toText = () => openNotes.get(path)?.inPane(pane.id)?.focusAtStart();

  const onTyped = (text: string, composing: boolean) => {
    // What is half composed is no title yet.
    isComposing.current = composing;
    if (composing) return;
    // Nothing came of it: a title from elsewhere that waited for it is shown now.
    if (text === shown.current) {
      if (typing.current === undefined) showTitle(title);
      return;
    }
    shown.current = text;
    const note = openNotes.get(path);
    if (note === undefined) return;
    const now = typing.current ?? { edit: note.editTitle(), was: title, said: title };
    const typed = cleanNoteTitle(text);
    typing.current = { ...now, said: typed === "" ? now.was : typed };
    if (typed === "") now.edit.revert();
    else now.edit.set(typed);
  };

  return (
    <div className="note-name-line">
      <h1 ref={heading} className="note-name">
        <NameField
          ref={field}
          path={path}
          label={t(namingMessages.noteTitle)}
          onPressedOff={isRead ? () => {} : undefined}
          onTyped={onTyped}
          onEnd={(by) => {
            if (by === "leaving") setAsked(false);
            over();
            if (by === "enter") toText();
          }}
          onEscape={() => {
            typing.current?.edit.revert();
            over();
            toText();
          }}
        />
      </h1>
    </div>
  );
};
