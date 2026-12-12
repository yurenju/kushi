import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  type InvalidNotePath,
  isNote,
  type NoteFile,
  type NotePath,
  parseNotePath,
  type Vault,
} from "../../core/vault/index.ts";
import {
  type AutosaveGroup,
  type Clock,
  createAutosave,
  openForEditing,
  saveNote,
} from "../../core/saving/index.ts";
import { mountEditor } from "../../editor/view/index.ts";
import { err, gen, match, type Result, unreachable } from "../../lib/result/index.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";

/**
 * Mounts the editor on `file` inside `host` and saves what is typed back to
 * it: about a second after typing stops, and at once when the editor goes
 * (another note opens). Returns a function that does the latter.
 */
const editAndSave = (
  host: HTMLElement,
  { vault, path, file }: { vault: Vault; path: NotePath; file: NoteFile },
  { autosaves, clock }: { autosaves: AutosaveGroup; clock: Clock },
): (() => void) => {
  const opened = openForEditing(path, file);
  const view = mountEditor(host, opened.text);
  let saved = opened.saved;
  const autosave = createAutosave({
    clock,
    write: async () =>
      match(await saveNote(vault, saved, view.text()), {
        Ok: ({ value }) => {
          saved = value;
          return true;
        },
        // Changes not written stay in the editor and pending; conflict
        // copies and failure notices come later (#64).
        Err: ({ error }) =>
          match(error, {
            ChangedOutside: () => false,
            FileNotFound: () => false,
            VaultAccessFailed: () => false,
          }),
      }),
  });
  const untrack = autosaves.track(autosave);
  const unsubscribe = view.onTextChange(autosave.changed);
  return () => {
    unsubscribe();
    // The write takes the editor's text right away, so the editor can go now.
    void autosave.flush().then(untrack);
    view.destroy();
  };
};

/** The editor on a note, saving as it is edited; another note needs a new key. */
const NoteEditor = (props: { readonly path: NotePath; readonly file: NoteFile }) => {
  const host = useRef<HTMLDivElement>(null);
  const vault = useVault();
  const { autosaves, clock } = useSaving();
  const { path, file } = props;
  useEffect(() => {
    if (host.current === null) return undefined;
    return editAndSave(host.current, { vault, path, file }, { autosaves, clock });
  }, [vault, path, file, autosaves, clock]);
  return <div ref={host} />;
};

class NotANote {
  readonly _tag = "NotANote";
}

/** The note an address names: a valid path to a Markdown file. */
const noteToOpen = (raw: string): Result<NotePath, InvalidNotePath | NotANote> => {
  const path = parseNotePath(raw);
  return path._tag === "Ok" && !isNote(path.value) ? err(new NotANote()) : path;
};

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
