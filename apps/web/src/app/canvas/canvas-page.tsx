import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type Canvas,
  type Card,
  openableUrl,
  parseCanvas,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import {
  canOpen,
  nameOf,
  type NotePath,
  parseNotePath,
  type ReadNoteError,
  splitExtension,
} from "@kushi/core/core/vault/index.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import { failureOf, fileAt } from "@kushi/core/sync/diagnostics/index.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import type { Startup } from "../startup.ts";
import { afterPaint } from "../vault/after-paint.ts";
import { useComingBack } from "../vault/coming-back.ts";
import { useMoves } from "../vault/moves.ts";
import { NoNote, NotThere } from "../vault/no-note.tsx";
import { openFile } from "../vault/open-file.ts";
import { sizeFor, useRecorder } from "../vault/recording.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { CanvasPathContext } from "./canvas-card.tsx";
import { isOffline } from "../../adapters/remote-vault.ts";
import { FindFileContext, onReadAgain, useCanvasFiles } from "./canvas-files.ts";
import { CanvasPane } from "./canvas-pane.tsx";
import { canvasPlace, keepCanvasPlace } from "./canvas-places.ts";
import "../styles/canvas.css";

type Loaded =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Opened"; readonly text: string; readonly canvas: Canvas }
  | { readonly _tag: "NotFound" }
  | { readonly _tag: "Unreadable"; readonly offline: boolean }
  | { readonly _tag: "NotACanvas" };

const loadedFrom = (text: string): Loaded =>
  match(parseCanvas(text), {
    Ok: ({ value }): Loaded => ({ _tag: "Opened", text, canvas: value }),
    Err: ({ error }) => match(error, { NotACanvas: (): Loaded => ({ _tag: "NotACanvas" }) }),
  });

/** What to show in place of a canvas whose file could not be read. */
const loadedWithout = (error: ReadNoteError, offline: boolean): Loaded =>
  match(error, {
    FileNotFound: (): Loaded => ({ _tag: "NotFound" }),
    NotUtf8: () => ({ _tag: "NotACanvas" }),
    VaultAccessFailed: () => ({ _tag: "Unreadable", offline }),
  });

/**
 * The canvas (白板) at `/n/<path>`, `raw` as the address writes it: read
 * once the notes being left are written, and again when the file may have
 * changed. It is only read, never written.
 */
export const CanvasPage = (props: { readonly raw: string; readonly startup: Startup }) => {
  const { raw, startup } = props;
  const named = useMemo(() => parseNotePath(raw), [raw]);
  const vault = useVault();
  const { autosaves } = useSaving();
  const moves = useMoves();
  const router = useRouter();
  const comingBack = useComingBack();
  const recorder = useRecorder();
  const [loaded, setLoaded] = useState<Loaded>({ _tag: "Loading" });

  useEffect(() => {
    startup.noteOpening(raw);
    if (named._tag === "Err") {
      startup.noteShown(false);
      return undefined;
    }
    const path = named.value;
    let live = true;
    const operation = recorder.start("NoteOpened");
    let painted: (() => void) | undefined;
    const open = async () => {
      const read = await openFile(vault, autosaves, moves, path, operation);
      if (!live) return;
      if (read._tag === "Ok" && read.value.moved) {
        operation.end({ outcome: "moved", path: fileAt(path) });
        // Its own address opens it.
        void router.navigate({ to: "/n/$", params: { _splat: read.value.path }, replace: true });
        return;
      }
      if (read._tag === "Err") {
        operation.end({ outcome: "failed", path: fileAt(path), ...failureOf(read.error) });
        startup.noteShown(false);
        setLoaded(loadedWithout(read.error, isOffline(vault)));
        return;
      }
      const { file } = read.value;
      const status = remoteOf(vault);
      operation.step("render");
      setLoaded(loadedFrom(file.text));
      startup.noteShown(true);
      painted = afterPaint(() =>
        operation.end({
          outcome: "opened",
          path: fileAt(path, sizeFor(operation, file.text)),
          from: status === undefined ? "folder" : status.noteFrom?.(file),
        }),
      );
    };
    const opening = open();
    /** How many times it was read again, and which of them is on screen: an answer older than that comes too late. */
    let asked = 0;
    let shown = 0;
    const forget = onReadAgain(vault, comingBack, async () => {
      await opening;
      asked += 1;
      const turn = asked;
      const read = await vault.readNote(path);
      if (!live || turn < shown) return;
      // What is on screen stays while it cannot be read, as offline.
      if (read._tag === "Err" && read.error._tag === "VaultAccessFailed") return;
      shown = turn;
      setLoaded((last) =>
        match(read, {
          Ok: ({ value: { text } }) =>
            last._tag === "Opened" && last.text === text ? last : loadedFrom(text),
          Err: ({ error }) => loadedWithout(error, isOffline(vault)),
        }),
      );
    });
    return () => {
      live = false;
      forget();
      painted?.();
      // Only when it was not there yet: an operation ends once.
      operation.end({ outcome: "left", path: fileAt(path) });
    };
  }, [vault, autosaves, moves, router, comingBack, recorder, startup, raw, named]);

  if (named._tag === "Err") return <NotThere path={raw}>找不到白板</NotThere>;
  switch (loaded._tag) {
    case "Loading":
      return null;
    case "Opened":
      return <OpenCanvas path={named.value} canvas={loaded.canvas} />;
    case "NotFound":
      return <NotThere path={raw}>找不到白板</NotThere>;
    case "Unreadable":
      return (
        <NoNote {...(loaded.offline ? { more: "離線時只能打開在這台裝置看過的白板。" } : {})}>
          打不開這個白板。
        </NoNote>
      );
    case "NotACanvas":
      return (
        <NoNote more="檔案可能壞了，或是用 Kushi 還不認得的格式存的。Kushi 沒有改動這個檔案。">
          讀不懂這個白板。
        </NoNote>
      );
    default:
      return unreachable(loaded);
  }
};

const OpenCanvas = (props: { readonly path: NotePath; readonly canvas: Canvas }) => {
  const { path } = props;
  const vault = useVault();
  const router = useRouter();
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const find = useCanvasFiles();
  const [name] = splitExtension(nameOf(path));
  const place = useMemo(() => canvasPlace(vault.name, path), [vault, path]);
  const onView = useCallback(
    (view: View) => keepCanvasPlace(vault.name, path, view),
    [vault, path],
  );

  const open = (card: Card) => {
    switch (card.kind) {
      case "text":
        return;
      case "link": {
        // The file may come from anyone: nothing but a web page is opened, and it learns nothing of Kushi.
        const url = openableUrl(card.url);
        if (url !== undefined) window.open(url, "_blank", "noopener,noreferrer");
        return;
      }
      case "file": {
        const file = find(card.file);
        if (file === "missing" || file === "unknown" || !canOpen(file)) return;
        void router.navigate({ to: "/n/$", params: { _splat: file } });
        return;
      }
      default:
        unreachable(card);
    }
  };

  return (
    <div className="canvas-page">
      <h1 ref={heading} className="canvas-name">
        {name}
      </h1>
      <FindFileContext value={find}>
        <CanvasPathContext value={path}>
          <CanvasPane
            name={name}
            canvas={props.canvas}
            place={place}
            onView={onView}
            onOpen={open}
          />
        </CanvasPathContext>
      </FindFileContext>
    </div>
  );
};
