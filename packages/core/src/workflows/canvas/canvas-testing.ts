// A canvas (白板) open in a pane, all that its saving uses in memory: what a
// person, another program or another device does to it, and what comes of that.
import {
  type CanvasEvent,
  type CanvasKey,
  nodeById,
  type Point,
  toScreen,
  type View,
} from "../../core/canvas/index.ts";
import { filesAfterMoves, type VaultFiles, vaultFilesOf } from "../../core/links/index.ts";
import { copyMark } from "../../core/saving/copy-mark-testing.ts";
import { createAutosaveGroup } from "../../core/saving/index.ts";
import { createManualClock } from "../../core/saving/manual-clock.ts";
import type { NotePath, Vault } from "../../core/vault/index.ts";
import type { MemoryVault } from "../../core/vault/memory-vault.ts";
import { panic } from "../../lib/result/index.ts";
import { noRecorder } from "../../sync/diagnostics/index.ts";
import type { ComingBackCheck } from "../read-again.ts";
import type { OpenCanvas, Unwritten } from "../open-files.ts";
import type { SavingNews } from "../saving-news.ts";
import { openCanvasFile, type WritingInCards } from "./canvas-session.ts";
import { createOpenCanvases } from "./open-canvases.ts";

/** Resolves once all that goes on is done: nothing here takes longer than its promises. */
export const done = async (): Promise<void> => {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
};

/** No editor: nothing is ever composed, and what is typed is told to the state machine by the test. */
const noEditor: WritingInCards = {
  settle: () => undefined,
  finish: () => undefined,
  filesMoved: (_linksIn, tell) => tell(),
  composing: () => false,
  composed: async () => undefined,
};

type NewsOf<Tag extends SavingNews["_tag"]> = Extract<SavingNews, { readonly _tag: Tag }>;

const NONE_HELD = { command: false, shift: false, alt: false };

/**
 * Opens the canvas at `path` in `vault`, to be edited, at `view` in a pane:
 * what is dragged is in sight there. Its clock moves only when told.
 */
export const openCanvasAt = async (
  vault: MemoryVault,
  path: NotePath,
  view: View = { x: -200, y: -150, zoom: 1 },
) => {
  const [reads, writes]: [NotePath[], string[]] = [[], []];
  const { readNote, writeNote } = vault;
  const watched: Vault = {
    ...vault,
    readNote: (file) => {
      reads.push(file);
      return readNote(file);
    },
    writeNote: (file, text, version) => {
      writes.push(text);
      return writeNote(file, text, version);
    },
  };
  const clock = createManualClock();

  const listNow = async (): Promise<VaultFiles> => {
    const tree = await vault.listTree();
    return tree._tag === "Ok" ? vaultFilesOf(tree.value) : panic("the vault is not listed");
  };
  let files = await listNow();
  const listeners = new Set<() => void>();
  const list = async () => {
    files = await listNow();
    for (const listener of listeners) listener();
  };

  const checks = new Set<ComingBackCheck>();
  const told: SavingNews[] = [];
  const opened = new Map<NotePath, OpenCanvas>();
  const unwritten = new Map<NotePath, Unwritten>();
  const read = await vault.readNote(path);
  const canvas = openCanvasFile(
    path,
    read._tag === "Ok" ? read.value : panic("the canvas is not read", read.error),
    {
      vault: watched,
      autosaves: createAutosaveGroup(),
      clock,
      tell: (news) => told.push(news),
      comingBack: {
        checkNote: (check) => {
          checks.add(check);
          return () => checks.delete(check);
        },
      },
      recorder: noRecorder,
      openNotes: {
        addCanvas: (at, one) => {
          opened.set(at, one);
          return () => opened.delete(at);
        },
        keepUnwritten: (at, changes) => unwritten.set(at, changes),
        forgetUnwritten: (at, changes) => {
          if (unwritten.get(at) === changes) unwritten.delete(at);
        },
        takeUnwritten: (at) => {
          const changes = unwritten.get(at);
          unwritten.delete(at);
          return changes;
        },
      },
      listing: {
        files: () => files,
        provisional: () => false,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      relistVault: () => void list(),
      openCanvases: createOpenCanvases(),
      written: () => undefined,
      copyMark,
      frames: { animates: () => false, request: () => 0, cancel: () => undefined },
    },
  );
  if (canvas._tag === "Err") return panic("it is no canvas");
  const session = canvas.value.view({
    view,
    leave: () => undefined,
    open: () => undefined,
    writing: () => noEditor,
  });
  const { store } = session;
  store.measured({ width: 1000, height: 700 });
  session.editable(true);

  const news = () => told.filter(({ _tag }) => _tag !== "SaveFailureOver" && _tag !== "GoneOver");
  /** The canvas as whoever moves or deletes its file has it. */
  const file = () => opened.get(session.path()) ?? panic("the canvas is not open");
  const middleOf = (id: string): Point => {
    const { view: now, shown } = store.state();
    const { x, y, width, height } = (nodeById(shown, id) ?? panic(`no card ${id}`)).rect;
    return toScreen(now, { x: x + width / 2, y: y + height / 2 });
  };
  /** Drags the card `id`, and all selected with it, by `by` to the right; `before` it is let go, more may happen. */
  const drag = async (id: string, by: number, before?: () => Promise<void>) => {
    const from = middleOf(id);
    const to = { x: from.x + by, y: from.y };
    const mouse = { pointer: 1, time: clock.now().getTime(), held: NONE_HELD };
    store.send({ ...mouse, type: "down", at: from, touch: false, scrollable: undefined });
    store.send({ ...mouse, type: "move", at: to, pressed: true });
    await before?.();
    store.send({ ...mouse, type: "up", at: to });
  };
  const press = (key: CanvasKey) =>
    store.send({ type: "key", key, card: undefined, time: 0, held: NONE_HELD });

  return {
    session,
    store,
    clock,
    reads,
    /** Each text it asked the vault to write to a file there is. */
    writes,
    /** What it told of its saving, in order, but that something told before is over. */
    news,
    /** The last of those, which is of this kind. */
    lastNews: <Tag extends SavingNews["_tag"]>(tag: Tag): NewsOf<Tag> => {
      const last = news().at(-1);
      const isIt = (one: SavingNews | undefined): one is NewsOf<Tag> => one?._tag === tag;
      return isIt(last) ? last : panic(`it told ${last?._tag ?? "nothing"} last, not ${tag}`);
    },
    /** The last it told, of any kind. */
    lastTold: () => told.at(-1),
    file,
    send: (event: CanvasEvent) => store.send(event),
    drag,
    undo: () => press("undo"),
    /** Takes the card `id` off. */
    remove: (id: string) => {
      store.send({ type: "select", ids: [id] });
      press("remove");
    },
    /** The files the cards show, and the texts of the others. */
    cards: () =>
      store
        .state()
        .canvas.nodes.map((node) =>
          node.kind === "file" ? node.file : node.kind === "text" ? node.text : node.id,
        ),
    xOf: (id: string) => nodeById(store.state().canvas, id)?.rect.x,
    /** Lets `ms` go by, and what comes due in it be done. */
    wait: async (ms: number) => {
      clock.advance(ms);
      await done();
    },
    /** Lists the vault again, as the app does once told that it changed. */
    list,
    /** The person comes back to Kushi: the vault is listed, then what is open is looked at. */
    comeBack: async () => {
      await list();
      await Promise.all([...checks].map((check) => check()));
      await done();
    },
    /** Kushi moves the file at `from`, not the canvas: gives what that made of the open canvas. */
    moveInKushi: async (from: NotePath, to: NotePath) => {
      const moves = new Map([[from, to]]);
      const plan = { before: files, after: filesAfterMoves(files, moves), moves };
      const version = await vault.readVersion(from);
      if (version._tag === "Err") return panic("there is no file to move", version.error);
      const moved = await vault.moveFile(from, to, version.value);
      if (moved._tag === "Err") return panic("the file is not moved", moved.error);
      const became = file().filesMoved(plan);
      await list();
      await done();
      return became;
    },
  };
};
