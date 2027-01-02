// The trash page (垃圾桶) at work: the deleted files of the vault open, as
// its server last listed them, and putting them back, one or many. Every pane
// that shows the trash goes by the same one.
import { match } from "../../lib/result/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import type { RequestError, TrashedFile } from "../../sync/protocol.ts";
import type { ServerTrash } from "../../sync/server-trash.ts";

/** Why the server did not do what was asked: it cannot be reached, or it refused or failed. */
export type TrashTrouble = "offline" | "failed";

/**
 * Why a file was not put back: that, it is no longer in the trash (`gone`),
 * or a file stands where its folder was (`folderTaken`).
 */
export type WhyNotRestored = TrashTrouble | "gone" | "folderTaken";

/** A file put back, at `path`: another than it had, where that is taken. */
export type RestoredFile = { readonly file: TrashedFile; readonly path: NotePath };

export type NotRestored = { readonly file: TrashedFile; readonly why: WhyNotRestored };

/** What came of putting files back. */
export type RestoreReport = {
  readonly restored: readonly RestoredFile[];
  readonly left: readonly NotRestored[];
};

export type TrashState = {
  /** The deleted files, the last deleted first; undefined until they are read. */
  readonly files: readonly TrashedFile[] | undefined;
  /** Why they could not be read, where there are none to show. */
  readonly trouble: TrashTrouble | undefined;
  /** The IDs of those being put back. */
  readonly restoring: ReadonlySet<string>;
};

export type TrashSession = {
  readonly state: () => TrashState;
  /** Calls `listener` each time the state changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * A page that shows the trash opens: the files are read for it. Where that
   * fails, it says why in place of those read before, which are seen only
   * while the server is reached, unless another page has them on screen.
   * Returns a function that says the page is closed.
   */
  readonly open: () => () => void;
  /** Reads them again under a page that shows them, or says it cannot: where that fails, they stay as they were. */
  readonly refresh: () => Promise<void>;
  /** What is in the file `id`. */
  readonly read: ServerTrash["read"];
  /**
   * Puts `files` back; one that fails leaves the others to go on, but once
   * the server cannot be reached no more are tried. Resolves once this device
   * has those put back; the files are then read again.
   */
  readonly restore: (files: readonly TrashedFile[]) => Promise<RestoreReport>;
};

/** How many are put back at a time: a folder of many is done soon, the server not flooded. */
const AT_A_TIME = 6;

const troubleOf = (error: RequestError): TrashTrouble =>
  error._tag === "ServerUnreachable" ? "offline" : "failed";

export const createTrashSession = (trash: ServerTrash): TrashSession => {
  let state: TrashState = { files: undefined, trouble: undefined, restoring: new Set() };
  const listeners = new Set<() => void>();
  const change = (next: Partial<TrashState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  /** How many pages show it now. */
  let pages = 0;

  /** One at a time: a list read while files are put back would show some of them again. */
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const done = turn.then(run);
    const over = () => undefined;
    turn = done.then(over, over);
    return done;
  };

  const readList = (failed: (trouble: TrashTrouble) => void) =>
    inTurn(async () => {
      const listed = await trash.list();
      if (listed._tag === "Ok") change({ files: listed.value, trouble: undefined });
      else failed(troubleOf(listed.error));
    });
  const refresh = () =>
    readList((trouble) => {
      if (state.files === undefined) change({ trouble });
    });

  const putBack = async (files: readonly TrashedFile[]): Promise<RestoreReport> => {
    // Two that were at one path go in turn, so the last deleted gets its name back.
    const byPath = [...Map.groupBy(files, ({ path }) => path).values()];
    const outcomes = new Map<string, RestoredFile | NotRestored>();
    let unreachable = false;
    const putBackOne = async (file: TrashedFile): Promise<RestoredFile | NotRestored> => {
      if (unreachable) return { file, why: "offline" };
      const restored = await trash.restore(file.id);
      if (restored._tag === "Ok") {
        change({ files: state.files?.filter(({ id }) => id !== file.id) });
        return { file, path: restored.value.path };
      }
      const failed = (error: RequestError): WhyNotRestored => {
        const why = troubleOf(error);
        unreachable ||= why === "offline";
        return why;
      };
      const why = match(restored.error, {
        NotInTrash: (): WhyNotRestored => "gone",
        FileNotFound: (): WhyNotRestored => "folderTaken",
        // It gets another name, so only a server that knows of none says this.
        AlreadyExists: (): WhyNotRestored => "failed",
        Unauthenticated: failed,
        Forbidden: failed,
        IncompatibleApiVersion: failed,
        ServerUnreachable: failed,
        ServerFailed: failed,
      });
      return { file, why };
    };
    const next = byPath.values();
    const putBackSome = async () => {
      for (const group of next) {
        for (const file of group) outcomes.set(file.id, await putBackOne(file));
      }
    };
    await Promise.all(Array.from({ length: AT_A_TIME }, putBackSome));
    const inOrder = files.flatMap(({ id }) => outcomes.get(id) ?? []);
    return {
      restored: inOrder.filter((outcome) => "path" in outcome),
      left: inOrder.filter((outcome) => "why" in outcome),
    };
  };

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open: () => {
      pages += 1;
      void (pages > 1 ? refresh() : readList((trouble) => change({ files: undefined, trouble })));
      return () => {
        pages -= 1;
      };
    },
    refresh,
    read: trash.read,
    restore: async (files) => {
      const asked = files.filter(({ id }) => !state.restoring.has(id));
      const ids = new Set(asked.map(({ id }) => id));
      change({ restoring: new Set([...state.restoring, ...ids]) });
      const report = await inTurn(async () => {
        const done = await putBack(asked);
        if (done.restored.length > 0) await trash.settle();
        change({ restoring: new Set([...state.restoring].filter((id) => !ids.has(id))) });
        return done;
      });
      // Not waited for: what it came to is known.
      if (report.restored.length > 0 || report.left.some(({ why }) => why !== "offline")) {
        void refresh();
      }
      return report;
    },
  };
};
