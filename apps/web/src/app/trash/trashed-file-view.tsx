import { useEffect, useId, useRef, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { imageMimeTypeOf, isCanvas, isNote, type NotePath } from "@kushi/core/core/vault/index.ts";
import { decodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import type { TrashedFile } from "@kushi/core/sync/protocol.ts";
import type { TrashSession, TrashTrouble } from "@kushi/core/workflows/trash/trash-session.ts";
import { t } from "../../lib/i18n/index.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { trashPageAt } from "../panes/trash-item.ts";
import { focusOnPage } from "../shell/page-focus.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { shownName } from "../vault/moving.ts";
import { useTrashBack } from "./trash-back.ts";
import { useTrashState } from "./trash-sessions.ts";
import { deletedText } from "./trash-text.ts";
import { TrashTroubled } from "./trash-troubled.tsx";
import { trashMessages } from "./trash.messages.ts";
import { TrashedNote } from "./trashed-note.tsx";
import { useRestore } from "./use-restore.ts";

/**
 * One deleted file (`id`) to look at before it is restored (還原): a note or
 * an image as it was, and of anything else only what it is. Nothing in it
 * can be changed.
 */
export const TrashedFileView = (props: {
  readonly id: string;
  readonly session: TrashSession;
  readonly online: boolean;
  readonly clock: Clock;
}) => {
  const { id, session, online, clock } = props;
  const why = useId();
  const state = useTrashState();
  const restore = useRestore(session);
  const goBack = useTrashBack();
  /** The file while it is restored: it is off the list before all of that is done. */
  const [asked, setAsked] = useState<TrashedFile | undefined>(undefined);
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);

  const file = asked ?? state?.files?.find((one) => one.id === id);
  if (file === undefined) {
    return (
      <div className="trash-page">
        {state?.files !== undefined ? (
          <Gone />
        ) : state?.trouble === undefined ? (
          <p className="trash-note">{t(trashMessages.loading)}</p>
        ) : (
          <TrashTroubled
            text={t(state.trouble === "offline" ? trashMessages.offline : trashMessages.failed)}
            onRetry={session.refresh}
          />
        )}
      </div>
    );
  }

  const isBusy = asked !== undefined || state?.restoring.has(id) === true;
  const onRestore = async () => {
    if (!online || isBusy) return;
    setAsked(file);
    const { restored } = await restore([file]);
    // Another page may be open here by now.
    if (!isHere.current) return;
    if (restored.length > 0) goBack();
    else setAsked(undefined);
  };
  const now = clock.now();
  return (
    <div className="trashed-file">
      <div className="trashed-file-column">
        <div className="trashed-file-bar">
          <p>
            {deletedText(file, now)}
            {!online && <span id={why}>{t(trashMessages.cannotRestoreOffline)}</span>}
          </p>
          <button
            type="button"
            className="button button-primary"
            aria-describedby={online ? undefined : why}
            aria-disabled={!online || isBusy}
            onClick={() => void onRestore()}
          >
            {t(isBusy ? trashMessages.restoring : trashMessages.restore)}
          </button>
        </div>
      </div>
      <Content id={id} path={file.path} session={session} online={online} />
    </div>
  );
};

/** In place of a file that was restored elsewhere, or whose days are over. */
const Gone = () => (
  <>
    <p className="trash-note" role="status">
      {t(trashMessages.gone)}
    </p>
    <p>
      <PaneLink item={trashPageAt(undefined)} className="activity-path">
        {t(trashMessages.backToTrash)}
      </PaneLink>
    </p>
  </>
);

type Read =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Loaded"; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly _tag: "Failed"; readonly trouble: TrashTrouble }
  | { readonly _tag: "Gone" };

/** What is in the file `id`, read from the server; only what it is where Kushi cannot show it. */
const Content = (props: {
  readonly id: string;
  readonly path: NotePath;
  readonly session: TrashSession;
  readonly online: boolean;
}) => {
  const { id, path, session, online } = props;
  const type = imageMimeTypeOf(path);
  const shows = isNote(path) || type !== undefined;
  const page = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState<Read>({ _tag: "Loading" });
  const [attempt, setAttempt] = useState(0);
  // As it opens, and again once the server is reached again.
  useEffect(() => {
    if (!shows) return undefined;
    let closed = false;
    void session.read(id).then((result) => {
      if (closed) return;
      if (result._tag === "Ok") {
        setRead({ _tag: "Loaded", bytes: result.value.content });
        return;
      }
      const { error } = result;
      const isGone = error._tag === "NotInTrash";
      if (isGone) void session.refresh();
      const failed: Read = isGone
        ? { _tag: "Gone" }
        : {
            _tag: "Failed",
            trouble: error._tag === "ServerUnreachable" ? "offline" : "failed",
          };
      // What was read stays, whatever the server says now.
      setRead((last) => (last._tag === "Loaded" ? last : failed));
    });
    return () => {
      closed = true;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `online` and `attempt` are when to ask again, not what is asked
  }, [session, id, shows, online, attempt]);
  const isShown = !shows || read._tag === "Loaded";
  useEffect(() => {
    if (isShown && inPhoneLayout()) focusOnPage(page.current?.querySelector("h1"));
  }, [isShown]);

  const note = read._tag === "Loaded" && isNote(path) ? decodeUtf8(read.bytes) : undefined;
  return (
    <div ref={page}>
      {read._tag === "Loaded" && note?._tag === "Ok" ? (
        <TrashedNote path={path} text={note.value} />
      ) : (
        <div className="trashed-file-column">
          <div className="trash-page">
            <h1 className="trashed-file-name">{shownName(path)}</h1>
            {!shows || note?._tag === "Err" ? (
              <p className="trash-note">
                {t(isCanvas(path) ? trashMessages.canvasNotShown : trashMessages.fileNotShown)}
              </p>
            ) : read._tag === "Loaded" ? (
              <TrashedImage bytes={read.bytes} type={type ?? ""} name={shownName(path)} />
            ) : read._tag === "Loading" ? (
              <p className="trash-note">{t(trashMessages.loadingFile)}</p>
            ) : read._tag === "Gone" ? (
              <Gone />
            ) : (
              <TrashTroubled
                text={t(
                  read.trouble === "offline" ? trashMessages.offline : trashMessages.fileFailed,
                )}
                onRetry={() => setAttempt((last) => last + 1)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const TrashedImage = (props: {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly type: string;
  readonly name: string;
}) => {
  const { bytes, type, name } = props;
  const image = useRef<HTMLImageElement>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    if (image.current !== null) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [bytes, type]);
  return broken ? (
    <p className="trash-note">{t(trashMessages.imageBroken)}</p>
  ) : (
    <img ref={image} className="trashed-image" alt={name} onError={() => setBroken(true)} />
  );
};
