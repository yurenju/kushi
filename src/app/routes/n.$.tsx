import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  type InvalidNotePath,
  isNote,
  nameOf,
  type NoteFile,
  type NotePath,
  parseNotePath,
  type Vault,
  withoutNoteExtension,
} from "../../core/vault/index.ts";
import {
  type AutosaveGroup,
  type Clock,
  createAutosave,
  openForEditing,
  type SavedNote,
  type SaveError,
  saveNote,
} from "../../core/saving/index.ts";
import { mountEditor } from "../../editor/view/index.ts";
import {
  type AsyncResult,
  err,
  gen,
  match,
  ok,
  type Result,
  unreachable,
} from "../../lib/result/index.ts";
import { type Notices, useNotices } from "../notice/notices.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useTreeListing } from "../vault/tree-listing.ts";
import { useVault } from "../vault/vault-context.ts";

/** A note's name as notices say it: its file name without `.md`. */
const shownName = (path: NotePath): string => withoutNoteExtension(nameOf(path));

/** What a note's saving uses of the open vault besides the vault itself. */
type VaultServices = {
  readonly autosaves: AutosaveGroup;
  readonly clock: Clock;
  readonly notices: Notices;
  readonly relistTree: () => void;
};

const saveFailedKey = (path: NotePath) => `save-failed:${path}`;

/** Says the note was not written, until a later try (`retry`, 再試一次) writes it. */
const showSaveFailed = (notices: Notices, path: NotePath, retry: () => void) =>
  notices.show({
    key: saveFailedKey(path),
    tone: "danger",
    text: `「${shownName(path)}」沒有存進去。`,
    actions: [{ label: "再試一次", run: retry }],
  });

/** Says the note now has the outside version and where the editor's text went. */
const showKeptBoth = (notices: Notices, path: NotePath, copy: NotePath) =>
  notices.show({
    key: `kept-both:${path}`,
    tone: "info",
    text:
      `「${shownName(path)}」在別的地方被改過，已載入新的版本。` +
      `這裡的修改另存成「${shownName(copy)}」。`,
  });

/**
 * Writes into the conflict copy `copy` what `textNow` gives, again and again
 * until no text comes in during a write, so whoever swaps the editor right
 * after loses nothing typed. Resolves to the copy as last written.
 */
const catchUpCopy = async (
  vault: Vault,
  copy: SavedNote,
  textNow: () => string,
  clock: Clock,
): AsyncResult<SavedNote, SaveError> => {
  let inCopy = copy;
  while (textNow() !== inCopy.text) {
    const updated = await saveNote(vault, inCopy, textNow(), clock.now());
    if (updated._tag === "Err") return updated;
    // The copy changed outside too: what was typed is in a copy of it now.
    inCopy = match(updated.value, {
      Saved: ({ saved }) => saved,
      KeptBoth: ({ copy: next }) => next,
    });
  }
  return ok(inCopy);
};

/**
 * Mounts the editor on `file` inside `host` and saves what is typed back to
 * it: about a second after typing stops, and at once when the editor goes
 * (another note opens). Returns a function that does the latter.
 *
 * A file changed outside Kushi gets the editor's text saved as a conflict
 * copy, and the editor shows the outside version. A write that fails leaves
 * the change in the editor and a notice up until a later try (the next
 * change, 再試一次) writes it, even once the note is closed.
 */
const editAndSave = (
  host: HTMLElement,
  { vault, path, file }: { vault: Vault; path: NotePath; file: NoteFile },
  { autosaves, clock, notices, relistTree }: VaultServices,
): (() => void) => {
  const opened = openForEditing(path, file);
  let view = mountEditor(host, opened.text);
  let saved = opened.saved;
  /** The editor's text when it went; until then the editor has it. */
  let closedWith: string | undefined;
  const textNow = () => closedWith ?? view.text();

  /** Shows `text` in a new editor in place of the old one, keeping focus there. */
  const showInstead = (text: string) => {
    const focused = view.element.contains(document.activeElement);
    unsubscribe();
    view.destroy();
    view = mountEditor(host, text);
    unsubscribe = view.onTextChange(autosave.changed);
    if (focused) view.focus();
  };

  const failed = () => {
    showSaveFailed(notices, path, () => void tracked.flush());
    return false;
  };

  /** Both versions are kept: show the outside one, and say where Kushi's went. */
  const keptBoth = async (outside: SavedNote, copy: SavedNote): Promise<boolean> =>
    match(await catchUpCopy(vault, copy, textNow, clock), {
      Ok: ({ value: inCopy }) => {
        saved = outside;
        if (closedWith === undefined) showInstead(outside.text);
        else closedWith = outside.text;
        relistTree();
        showKeptBoth(notices, path, inCopy.path);
        return true;
      },
      Err: failed,
    });

  const autosave = createAutosave({
    clock,
    write: async (): Promise<boolean> =>
      match(await saveNote(vault, saved, textNow(), clock.now()), {
        Ok: ({ value }) => {
          notices.dismiss(saveFailedKey(path));
          return match(value, {
            Saved: ({ saved: now }) => {
              saved = now;
              return true;
            },
            KeptBoth: ({ saved: outside, copy }) => keptBoth(outside, copy),
          });
        },
        Err: failed,
      }),
  });
  const tracked = autosaves.track(autosave);
  let unsubscribe = view.onTextChange(autosave.changed);

  return () => {
    unsubscribe();
    closedWith = view.text();
    view.destroy();
    void tracked.close();
  };
};

/** The editor on a note, saving as it is edited; another note needs a new key. */
const NoteEditor = (props: { readonly path: NotePath; readonly file: NoteFile }) => {
  const host = useRef<HTMLDivElement>(null);
  const vault = useVault();
  const { autosaves, clock } = useSaving();
  const notices = useNotices();
  const treeListing = useTreeListing();
  const { path, file } = props;
  useEffect(() => {
    if (host.current === null) return undefined;
    return editAndSave(
      host.current,
      { vault, path, file },
      { autosaves, clock, notices, relistTree: treeListing.relist },
    );
  }, [vault, path, file, autosaves, clock, notices, treeListing]);
  return <div ref={host} />;
};

class NotANote {
  readonly _tag = "NotANote";
}

/** The note an address names: a valid path to a Markdown file. */
const noteToOpen = (raw: string): Result<NotePath, InvalidNotePath | NotANote> =>
  match(parseNotePath(raw), {
    Ok: ({ value: path }): Result<NotePath, InvalidNotePath | NotANote> =>
      isNote(path) ? ok(path) : err(new NotANote()),
    Err: ({ error }) => err(error),
  });

/**
 * Reads the note the address names, once the notes being left are written,
 * so it reads what was just typed in them.
 */
const openNote = (vault: Vault, autosaves: AutosaveGroup, raw: string) =>
  gen(async function* () {
    const path = yield* noteToOpen(raw);
    await autosaves.flush();
    const file = yield* await vault.readNote(path);
    return { path, file };
  });

type Loaded =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Opened"; readonly path: NotePath; readonly file: NoteFile }
  | { readonly _tag: "NotFound" }
  | { readonly _tag: "Unreadable" };

/** The note at `/n/<note path>` (ADR 0004), in the editor. */
const NotePage = () => {
  const vault = useVault();
  const { autosaves } = useSaving();
  const { _splat: raw = "" } = Route.useParams();
  const [loaded, setLoaded] = useState<{ readonly raw: string; readonly state: Loaded }>({
    raw,
    state: { _tag: "Loading" },
  });

  useEffect(() => {
    let live = true;
    void openNote(vault, autosaves, raw).then((read) => {
      if (!live) return;
      const state = match(read, {
        Ok: ({ value }): Loaded => ({ _tag: "Opened", ...value }),
        Err: ({ error }): Loaded =>
          match(error, {
            InvalidNotePath: () => ({ _tag: "NotFound" }),
            NotANote: () => ({ _tag: "NotFound" }),
            FileNotFound: () => ({ _tag: "NotFound" }),
            NotUtf8: () => ({ _tag: "Unreadable" }),
            VaultAccessFailed: () => ({ _tag: "Unreadable" }),
          }),
      });
      setLoaded({ raw, state });
    });
    return () => {
      live = false;
    };
  }, [vault, autosaves, raw]);

  // Until this path is read, show nothing rather than the previous note.
  const state = loaded.raw === raw ? loaded.state : { _tag: "Loading" as const };
  switch (state._tag) {
    case "Loading":
      return null;
    case "Opened":
      return <NoteEditor key={raw} path={state.path} file={state.file} />;
    case "NotFound":
      return (
        <div className="main-hint">
          <p>找不到筆記</p>
        </div>
      );
    case "Unreadable":
      return (
        <div className="main-hint">
          <p>打不開這篇筆記。</p>
        </div>
      );
    default:
      return unreachable(state);
  }
};

export const Route = createFileRoute("/n/$")({ component: NotePage });
