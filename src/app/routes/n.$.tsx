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
import { mountEditor } from "../../editor/view/index.ts";
import { err, gen, match, type Result, unreachable } from "../../lib/result/index.ts";
import { useVault } from "../vault/vault-context.ts";

/** The editor, mounted on `text`; a new text needs a new key. */
const NoteEditor = (props: { readonly text: string }) => {
  const host = useRef<HTMLDivElement>(null);
  const { text } = props;
  useEffect(() => {
    if (host.current === null) return undefined;
    return mountEditor(host.current, text).destroy;
  }, [text]);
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

/** Reads the note the address names. */
const openNote = (vault: Vault, raw: string) =>
  gen(async function* () {
    const path = yield* noteToOpen(raw);
    return yield* await vault.readNote(path);
  });

type Loaded =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Opened"; readonly file: NoteFile }
  | { readonly _tag: "NotFound" }
  | { readonly _tag: "Unreadable" };

/** The note at `/n/<note path>` (ADR 0004), in the editor. */
const NotePage = () => {
  const vault = useVault();
  const { _splat: raw = "" } = Route.useParams();
  const [loaded, setLoaded] = useState<{ readonly raw: string; readonly state: Loaded }>({
    raw,
    state: { _tag: "Loading" },
  });

  useEffect(() => {
    let live = true;
    void openNote(vault, raw).then((read) => {
      if (!live) return;
      const state = match(read, {
        Ok: ({ value }): Loaded => ({ _tag: "Opened", file: value }),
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
  }, [vault, raw]);

  // Until this path is read, show nothing rather than the previous note.
  const state = loaded.raw === raw ? loaded.state : { _tag: "Loading" as const };
  switch (state._tag) {
    case "Loading":
      return null;
    case "Opened":
      return <NoteEditor key={raw} text={state.file.text} />;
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
