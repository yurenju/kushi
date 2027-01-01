import {
  type MouseEvent,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { sameFolds } from "@kushi/core/core/note-places/index.ts";
import {
  caret,
  DESCRIPTION_AT,
  foldAround,
  keptFoldsOf,
  linkReplacements,
  openWithFolds,
  parseNoteText,
} from "@kushi/core/editor/core/index.ts";
import { useOpening } from "../panes/panes.tsx";
import {
  type EditorView,
  isCompositionEvent,
  mountEditor,
  type WindowPoint,
} from "../../editor/view/index.ts";
import { useNotices } from "../notice/notices.ts";
import { typingAreaAt } from "../shell/typing-area.ts";
import { embeddedIn, useEmbeddedNotes } from "../vault/embedded-notes.tsx";
import { createLinkOpener } from "../vault/link-opener.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { useNoteTitles } from "../vault/note-titles.ts";
import { useTaskStore } from "./task-store.ts";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** What the place a description is in can ask of it. */
export type TaskDescriptionHandle = {
  readonly focusAtStart: () => void;
  readonly focusAtEnd: () => void;
  /** As `EditorView.beginWriting` and `setReading`. */
  readonly beginWriting: (point: WindowPoint | undefined) => void;
  readonly endWriting: () => void;
};

/**
 * A task's description (說明, GLOSSARY.md) to read and write, in Kushi's
 * editor: a small note of its own, with no place in the vault. It knows
 * nothing of where it is shown. The editor has the text once it is there;
 * `onType` tells each change of it.
 */
export const TaskDescription = (props: {
  readonly ref?: Ref<TaskDescriptionHandle>;
  /** Whether it is the text of a page, and looks as a note's does, not a small one in a row. */
  readonly asPage?: boolean;
  /** The task's id: what was folded in its description (收合) is kept by that. */
  readonly of: string;
  /** The text it starts with, asked for as it opens. */
  readonly startsWith: () => string;
  /** While tasks cannot be changed: it can be read, selected and copied. */
  readonly readOnly: boolean;
  /** While it is read (閱讀): nothing is typed, but its boxes are checked. */
  readonly reading?: boolean;
  /** What it says while it is empty; when left out, as `readOnly` has it. */
  readonly hint?: string;
  readonly onType: (text: string) => void;
  /** The focus came to it. */
  readonly onFocus?: () => void;
  /** ↑ on its first row, for what is above to take the focus; without it, the caret goes to the start. */
  readonly onUp?: () => void;
  /** Esc, when it is neither an input method's nor the link suggestions'. */
  readonly onEscape: () => void;
  /**
   * A link in it is about to open another page: what is typed is to be kept.
   * Returns whether it was: if not, this page stays, with the text to copy.
   */
  readonly onOpenLink: () => boolean;
}) => {
  const { readOnly, of: id, reading = false } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const vault = useVault();
  const listing = useVaultListing();
  const noteTitles = useNoteTitles();
  const store = useTaskStore();
  const notices = useNotices();
  const opening = useOpening();
  const { leftNotes } = useSaving();
  const embeddedNotes = useEmbeddedNotes();

  const isRead = useEffectEvent(() => reading);
  const startsWith = useEffectEvent(() => props.startsWith());
  const onType = useEffectEvent((text: string) => props.onType(text));
  const onUp = useEffectEvent((): boolean => {
    props.onUp?.();
    return props.onUp !== undefined;
  });
  const onOpenLink = useEffectEvent(() => props.onOpenLink());

  // Before the panel or row it is in gives the focus to it.
  useLayoutEffect(() => {
    const element = host.current ?? panic("a description with nowhere to be");
    const linkFiles = {
      current: noteTitles.files,
      written: listing.writtenSince,
      onChange: noteTitles.subscribeFiles,
    };
    let closed = false;
    /** Opens the file at `to`, a word half composed in the text first. */
    const open = async (to: NotePath, beside: boolean) => {
      if (mounted.composing()) {
        mounted.element.blur();
        await mounted.settled();
      }
      if (closed || !onOpenLink()) return;
      (beside ? opening.openBeside : opening.open)({ kind: "file", path: to });
    };
    const links = createLinkOpener({
      files: linkFiles,
      provisional: listing.provisional,
      writer: () => DESCRIPTION_AT,
      open: (to, beside) => void open(to, beside),
      notices,
    });
    const begins = startsWith();
    const images = { files: linkFiles, notePath: DESCRIPTION_AT, read: vault.readBytes };
    const mounted = mountEditor(element, begins, {
      linkFiles,
      images,
      notes: embeddedIn({
        notes: embeddedNotes,
        files: linkFiles,
        images,
        provisional: listing.provisional,
        writer: () => DESCRIPTION_AT,
        open: (to, beside) => void open(to, beside),
        notices,
      }),
      onUpFromTop: () => onUp(),
      onOpenLink: links.open,
      typingArea: typingAreaAt(element),
      foldsSections: true,
      folds: openWithFolds(parseNoteText(begins), leftNotes.descriptionFolds.of(id)),
    });
    mounted.setReading(isRead());
    let foldsKept = keptFoldsOf(mounted.folds());
    /** Not where nothing was folded or opened since: the task may be on another page too, where it was. */
    const keepFolds = () => {
      const now = keptFoldsOf(mounted.folds());
      if (!sameFolds(foldsKept, now)) leftNotes.descriptionFolds.left(id, now);
      foldsKept = now;
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") keepFolds();
    };
    window.addEventListener("pagehide", keepFolds);
    document.addEventListener("visibilitychange", onHidden);
    mounted.element.ariaLabel = t(tasksMessages.description);
    view.current = mounted;
    // The hint shows only while there is nothing, not even a word being composed.
    const showHint = () =>
      element.toggleAttribute("data-empty", mounted.text() === "" && !mounted.composing());
    showHint();
    const unsubscribe = mounted.content.onTextChange(() => {
      showHint();
      onType(mounted.text());
    });
    const stopFollowing = store.onMoved((plan) => {
      // Once whoever keeps what is typed has done the same to that: told of it here first, it would do so twice.
      queueMicrotask(() => {
        if (!closed)
          mounted.content.replace((text) => linkReplacements(plan, DESCRIPTION_AT, text));
      });
    });
    element.addEventListener("compositionstart", showHint);
    element.addEventListener("compositionend", showHint);
    return () => {
      closed = true;
      // The window crosses 720px, say: a word half composed ends here, and goes along.
      if (mounted.composing()) {
        mounted.element.blur();
        onType(mounted.text());
      }
      keepFolds();
      window.removeEventListener("pagehide", keepFolds);
      document.removeEventListener("visibilitychange", onHidden);
      element.removeEventListener("compositionstart", showHint);
      element.removeEventListener("compositionend", showHint);
      unsubscribe();
      stopFollowing();
      links.close();
      mounted.destroy();
      view.current = undefined;
    };
  }, [id, vault, listing, noteTitles, store, notices, opening, leftNotes, embeddedNotes]);

  useEffect(() => view.current?.setReadOnly(readOnly), [readOnly]);
  useEffect(() => view.current?.setReading(reading), [reading]);

  const focusAt = (line: "first" | "last") => {
    const editor = view.current;
    if (editor === undefined) return;
    const { lines } = editor.state().note;
    const folds = editor.folds();
    // What is folded at the end stays so.
    const last = foldAround(folds, lines.length - 1)?.from ?? lines.length - 1;
    editor.focus();
    editor.select(line === "first" ? caret(0, 0) : caret(last, lines[last]?.text.length ?? 0));
  };
  useImperativeHandle(props.ref, () => ({
    focusAtStart: () => focusAt("first"),
    focusAtEnd: () => focusAt("last"),
    beginWriting: (point) => view.current?.beginWriting(point),
    endWriting: () => view.current?.setReading(true),
  }));

  return (
    <div
      ref={host}
      className={props.asPage === true ? "task-text" : "task-description"}
      data-hint={
        props.hint ??
        t(readOnly || reading ? tasksMessages.noDescription : tasksMessages.addDescription)
      }
      onFocus={() => {
        // Read (閱讀), it has the focus only for its keys to scroll.
        if (view.current?.element.hasAttribute("data-reading") !== true) props.onFocus?.();
      }}
      onMouseDown={(event: MouseEvent) => {
        // Beside or under the text is the text's too.
        if (reading || event.target !== event.currentTarget) return;
        // A word half composed ends first, as with a press anywhere else.
        if (view.current?.composing() === true) return;
        event.preventDefault();
        focusAt("last");
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isCompositionEvent(event.nativeEvent)) return;
        // Of a dialog it is in, too, which would close at once.
        event.preventDefault();
        props.onEscape();
      }}
    />
  );
};
