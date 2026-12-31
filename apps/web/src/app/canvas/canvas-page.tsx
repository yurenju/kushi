import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { openableUrl, type View } from "@kushi/core/core/canvas/index.ts";
import {
  canOpen,
  nameOf,
  type NoteFile,
  type NotePath,
  parseNotePath,
  type ReadNoteError,
  splitExtension,
} from "@kushi/core/core/vault/index.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import { failureOf, fileAt } from "@kushi/core/sync/diagnostics/index.ts";
import { useOpening, usePaneId, usePanes } from "../panes/panes.tsx";
import { isOffline, remoteOf } from "../../adapters/remote-vault.ts";
import { useNotices } from "../notice/notices.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import type { Startup } from "../startup.ts";
import { afterPaint } from "../vault/after-paint.ts";
import { useComingBack } from "../vault/coming-back.ts";
import { useMoves } from "../vault/moves.ts";
import { NoNote, NotThere } from "../vault/no-note.tsx";
import { openFile } from "../vault/open-file.ts";
import { useRecorder } from "../vault/recording.ts";
import { useSaving } from "../vault/saving-context.ts";
import { savingNoticesIn } from "../vault/saving-file.ts";
import { copyMark } from "../vault/file-names.ts";
import { useShownPath } from "../vault/moves.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { CanvasPathContext } from "./canvas-card.tsx";
import { FindFileContext, useCanvasFiles } from "./canvas-files.ts";
import { CanvasPane } from "./canvas-pane.tsx";
import {
  type CanvasFile,
  type CanvasServices,
  type CanvasSession,
  openCanvasFile,
} from "@kushi/core/workflows/canvas/canvas-session.ts";
import { onReadAgain } from "@kushi/core/workflows/read-again.ts";
import { sizeFor } from "@kushi/core/workflows/recording.ts";
import { browserFrames } from "./browser-frames.ts";
import { type CardWriting, createCardWriting } from "./card-writing.ts";
import { useOpenCanvases } from "./open-canvases-context.ts";
import type { OpensCard } from "./selection-actions.ts";
import { canvasPlace, keepCanvasPlace } from "./canvas-places.ts";
import "../styles/canvas.css";
import { sizeLabel } from "../size-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

type Loaded =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Opened"; readonly session: CanvasSession<CardWriting> }
  | { readonly _tag: "NotFound" }
  | { readonly _tag: "Unreadable"; readonly offline: boolean }
  | { readonly _tag: "NotACanvas" };

/** What to show in place of a canvas whose file could not be read. */
const loadedWithout = (error: ReadNoteError, offline: boolean): Loaded =>
  match(error, {
    FileNotFound: (): Loaded => ({ _tag: "NotFound" }),
    NotUtf8: () => ({ _tag: "NotACanvas" }),
    VaultAccessFailed: () => ({ _tag: "Unreadable", offline }),
  });

/** What opening a canvas needs of the open vault. */
const useCanvasServices = (): CanvasServices => {
  const vault = useVault();
  const { autosaves, clock, openNotes } = useSaving();
  const notices = useNotices();
  const listing = useVaultListing();
  const comingBack = useComingBack();
  const recorder = useRecorder();
  const openCanvases = useOpenCanvases();
  return useMemo(
    () => ({
      vault,
      autosaves,
      clock,
      tell: savingNoticesIn(notices),
      comingBack,
      recorder,
      openNotes,
      listing,
      relistVault: () => void listing.list(),
      openCanvases,
      written: (at, version, modifiedAt = clock.now().getTime()) =>
        listing.written(at, modifiedAt, version),
      copyMark,
      frames: browserFrames,
    }),
    [vault, autosaves, clock, notices, comingBack, recorder, openNotes, listing, openCanvases],
  );
};

/**
 * The canvas (白板) at `/n/<path>`, `raw` as the address writes it: read
 * once the files being left are written, then kept by its session
 * (canvas-session.ts), which goes on when Kushi moves the file: only the
 * address is another then. Open in another pane (窗格) already, nothing is
 * read: this is one more view of it.
 */
export const CanvasPage = (props: { readonly raw: string; readonly startup: Startup }) => {
  const { raw, startup } = props;
  const named = useMemo(() => parseNotePath(raw), [raw]);
  const services = useCanvasServices();
  const { vault, autosaves, recorder, comingBack, openCanvases } = services;
  const moves = useMoves();
  const opening = useOpening();
  const pane = usePaneId();
  const panes = usePanes();
  const [{ of, loaded }, setLoaded] = useState<{
    readonly of: string;
    readonly loaded: Loaded;
  }>({ of: raw, loaded: { _tag: "Loading" } });
  /** The session on screen, and whether it is to close once nothing takes it up again. */
  const open = useRef<{ readonly session: CanvasSession<CardWriting>; left: boolean } | undefined>(
    undefined,
  );

  useEffect(() => {
    /** Leaves the session, for the page's next address to take up within the same step, if it is where the file went. */
    const leave = () => {
      const { current } = open;
      if (current === undefined) return;
      current.left = true;
      queueMicrotask(() => {
        if (!current.left) return;
        current.session.close();
        if (open.current === current) open.current = undefined;
      });
    };
    startup.noteOpening(raw);
    if (named._tag === "Err") {
      startup.noteShown(false);
      return undefined;
    }
    const path = named.value;
    const { current } = open;
    if (current !== undefined && current.session.path() === path) {
      current.left = false;
      startup.noteShown(true);
      return leave;
    }
    const show = (next: Loaded) => {
      if (next._tag === "Opened") open.current = { session: next.session, left: false };
      setLoaded({ of: raw, loaded: next });
    };
    /** Shows `canvas` in this pane too. */
    const showView = (canvas: CanvasFile) =>
      show({
        _tag: "Opened",
        session: canvas.view({
          view: panes.canvasPlace(pane, path) ?? canvasPlace(vault.name, path),
          leave: opening.leave,
          open: (to) => opening.open({ kind: "file", path: to }),
          writing: createCardWriting,
        }),
      });
    const there = openCanvases.at(path);
    if (there !== undefined) {
      showView(there);
      startup.noteShown(true);
      return leave;
    }
    let live = true;
    const operation = recorder.start("NoteOpened");
    let painted: (() => void) | undefined;
    /** Opens what was read, unless another pane did meanwhile. */
    const opened = (file: NoteFile): void => {
      const meanwhile = openCanvases.at(path);
      if (meanwhile !== undefined) {
        showView(meanwhile);
        return;
      }
      match(openCanvasFile(path, file, services), {
        Ok: ({ value: canvas }) => showView(canvas),
        Err: () => show({ _tag: "NotACanvas" }),
      });
    };
    const begin = async () => {
      const read = await openFile(vault, autosaves, moves, path, operation);
      if (!live) return;
      if (read._tag === "Ok" && read.value.moved) {
        operation.end({ outcome: "moved", path: fileAt(path) });
        // Its own address opens it.
        opening.turnInto({ kind: "file", path: read.value.path });
        return;
      }
      if (read._tag === "Err") {
        operation.end({ outcome: "failed", path: fileAt(path), ...failureOf(read.error) });
        startup.noteShown(false);
        show(loadedWithout(read.error, isOffline(vault)));
        return;
      }
      const { file } = read.value;
      const status = remoteOf(vault);
      operation.step("render");
      opened(file);
      startup.noteShown(true);
      painted = afterPaint(() =>
        operation.end({
          outcome: "opened",
          path: fileAt(path, sizeFor(operation, file.text)),
          from: status === undefined ? "folder" : status.noteFrom?.(file),
        }),
      );
    };
    const beginning = begin();
    // Until it opened, it may yet: once it did, its session looks after its file.
    let asked = 0;
    let shown = 0;
    const forget = onReadAgain(vault, comingBack, async () => {
      await beginning;
      if (!live || open.current !== undefined) return;
      asked += 1;
      const turn = asked;
      const read = await vault.readNote(path);
      if (!live || open.current !== undefined || turn < shown) return;
      if (read._tag === "Err" && read.error._tag === "VaultAccessFailed") return;
      shown = turn;
      if (read._tag === "Ok") opened(read.value);
      else show(loadedWithout(read.error, isOffline(vault)));
    });
    return () => {
      live = false;
      forget();
      painted?.();
      // Only when it was not there yet: an operation ends once.
      operation.end({ outcome: "left", path: fileAt(path) });
      leave();
    };
  }, [
    vault,
    autosaves,
    moves,
    opening,
    comingBack,
    recorder,
    startup,
    services,
    openCanvases,
    pane,
    panes,
    raw,
    named,
  ]);

  if (named._tag === "Err") return <NotThere path={raw}>{t(canvasMessages.notFound)}</NotThere>;
  // The one of the address before, unless the file moved to this one.
  const isThis = of === raw || (loaded._tag === "Opened" && loaded.session.path() === named.value);
  if (!isThis) return null;
  switch (loaded._tag) {
    case "Loading":
      return null;
    case "Opened":
      return <OpenedCanvas path={named.value} raw={raw} session={loaded.session} />;
    case "NotFound":
      return <NotThere path={raw}>{t(canvasMessages.notFound)}</NotThere>;
    case "Unreadable":
      return (
        <NoNote {...(loaded.offline ? { more: t(canvasMessages.notOpenedOffline) } : {})}>
          {t(canvasMessages.notOpened)}
        </NoNote>
      );
    case "NotACanvas":
      return <NotACanvas />;
    default:
      return unreachable(loaded);
  }
};

const NotACanvas = () => (
  <NoNote more={t(canvasMessages.notUnderstoodWhy)}>{t(canvasMessages.notUnderstood)}</NoNote>
);

const OpenedCanvas = (props: {
  readonly path: NotePath;
  readonly raw: string;
  readonly session: CanvasSession<CardWriting>;
}) => {
  const { path, raw, session } = props;
  const { shows, over } = useSyncExternalStore(session.subscribe, session.status);
  const onlyLooks = usePhoneLayout();
  // Before the first press.
  useLayoutEffect(() => session.editable(!onlyLooks), [session, onlyLooks]);
  switch (shows) {
    case "canvas":
      return <CanvasOnPage path={path} session={session} over={onlyLooks ? undefined : over} />;
    case "gone":
      return <NotThere path={raw}>{t(canvasMessages.notFound)}</NotThere>;
    case "unreadable":
      return <NotACanvas />;
    default:
      return unreachable(shows);
  }
};

const CanvasOnPage = (props: {
  readonly path: NotePath;
  readonly session: CanvasSession<CardWriting>;
  /** The size limit its file is over, to say why it cannot be edited. */
  readonly over: number | undefined;
}) => {
  const { path, session, over } = props;
  const vault = useVault();
  const opening = useOpening();
  const panes = usePanes();
  const pane = usePaneId();
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const find = useCanvasFiles();
  const [name] = splitExtension(nameOf(useShownPath()(path)));
  const onView = useCallback(
    (view: View) => {
      keepCanvasPlace(vault.name, path, view);
      panes.leftCanvas({ pane, path, view });
    },
    [vault, path, panes, pane],
  );

  const goToFile = useCallback(
    (to: NotePath, beside = false) =>
      (beside ? opening.openBeside : opening.open)({ kind: "file", path: to }),
    [opening],
  );
  const opens: OpensCard = (card, beside = false) => {
    switch (card.kind) {
      case "text":
        return undefined;
      case "link": {
        // The file may come from anyone: nothing but a web page is opened, and it learns nothing of Kushi.
        const url = openableUrl(card.url);
        // A tab of its own is beside nothing.
        return url === undefined || beside
          ? undefined
          : () => void window.open(url, "_blank", "noopener,noreferrer");
      }
      case "file": {
        const file = find(card.file);
        if (file === "missing" || file === "unknown" || !canOpen(file)) return undefined;
        return () => goToFile(file, beside);
      }
      default:
        return unreachable(card);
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
            session={session}
            onView={onView}
            opens={opens}
            openFile={goToFile}
          />
        </CanvasPathContext>
      </FindFileContext>
      {over !== undefined && (
        <p className="canvas-read-only" role="note">
          {t(canvasMessages.tooLargeToEdit, { limit: sizeLabel(over) })}
        </p>
      )}
    </div>
  );
};
