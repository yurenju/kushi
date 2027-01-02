/**
 * The panes (窗格) of the vault open: how the main area is divided, what each
 * pane shows and which is in use (ADR 0025). It is the one source for the
 * note open now: the sidebar, the quick switcher, the commands and what
 * moves or deletes files ask here, not the address.
 */
import { taskPageWith } from "./task-page-item.ts";
import { useRouter } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  inUse,
  type NodeId,
  type Pane,
  paneAt,
  type PaneItem,
  type PaneLayout,
  panesOf,
  show,
  shownIn,
} from "@kushi/core/core/panes/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, isDay } from "@kushi/core/core/tasks/index.ts";
import { type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { useNotices } from "../notice/notices.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { panesMessages } from "./panes.messages.ts";
import { createPanes, type Panes, type PanesSnapshot, type PanesStore } from "./panes-store.ts";
import type { WindowLayouts } from "./window-layouts.ts";

const PanesContext = createContext<PanesStore | undefined>(undefined);

/** Keeps the panes of the vault open; another vault needs a new key. */
export const PanesProvider = (props: {
  /** The panes of the vault as they are kept. */
  readonly layouts: WindowLayouts;
  readonly clock: Clock;
  readonly children: ReactNode;
}) => {
  const router = useRouter();
  const [store] = useState(() => createPanes(router, props.layouts, props.clock));
  // No layout effect: those stop while a page's code is loading, and the router goes on.
  useEffect(() => store.connect(), [store]);
  return <PanesContext value={store}>{props.children}</PanesContext>;
};

const usePanesStore = (): PanesStore => useContext(PanesContext) ?? panic("no panes around this");

/** The panes, for what changes them or asks later; it is always the same, and renders nothing again. */
export const usePanes = (): Panes & Pick<PanesStore, "laidOutIn"> => usePanesStore();

/** The panes as they are laid out; renders again as that changes. */
export const usePaneLayout = (): PanesSnapshot => {
  const store = usePanesStore();
  const phone = usePhoneLayout();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return useMemo(() => {
    if (!phone) return snapshot;
    // The phone layout shows the one in use only.
    const used = inUse(snapshot.layout);
    const others = panesOf(snapshot.layout).filter((pane) => pane !== used);
    return { ...snapshot, hidden: others.map((pane) => pane.id), full: true };
  }, [snapshot, phone]);
};

/** `raw` as a path in the vault; an address may have anything. */
const pathOf = (raw: string): NotePath | undefined => {
  const path = parseNotePath(raw);
  return path._tag === "Ok" ? path.value : undefined;
};

/** The file a pane that shows `item` has open: a note, a canvas (白板), or a path with nothing there. */
export const fileOf = (item: PaneItem): NotePath | undefined => {
  return item.kind === "file" ? pathOf(item.path) : undefined;
};

/** The file a pane that shows `item` is about: the one open in it (`fileOf`), or the note whose change history (修改紀錄) is. */
export const fileAbout = (item: PaneItem): NotePath | undefined =>
  item.kind === "history" ? pathOf(item.path) : fileOf(item);

/** The files open in the panes, those hidden too. */
export const filesIn = (layout: PaneLayout): readonly NotePath[] =>
  panesOf(layout).flatMap((pane) => fileOf(shownIn(pane)) ?? []);

/** The file open in the pane in use: the current one, wherever only one can be. */
export const currentFile = (layout: PaneLayout): NotePath | undefined =>
  fileOf(shownIn(inUse(layout)));

/** The file open in the pane in use (`currentFile`); renders again as it changes. */
export const useCurrentFile = (): NotePath | undefined => currentFile(usePaneLayout().layout);

/** The file, or the folder, the pane in use is at: the one whose place the file tree shows. */
export const useCurrentEntry = (): NotePath | undefined => {
  const item = shownIn(inUse(usePaneLayout().layout));
  return item.kind === "folder" ? pathOf(item.path) : fileOf(item);
};

/** The day with no daily note yet that a pane that shows `item` is at. */
export const dayOf = (item: PaneItem): Day | undefined =>
  item.kind === "day" && isDay(item.day) ? item.day : undefined;

/** Whether the pane in use shows the task page (任務頁), with whatever it is shown, but not the page of one task. */
export const isOnTaskPage = (layout: PaneLayout): boolean => {
  const item = shownIn(inUse(layout));
  return item.kind === "tasks" && taskShownIn(item) === undefined;
};

/** The ID of the task `item` is of: its page in the phone layout (任務內頁), the task open in the list on a computer. */
export const taskShownIn = (item: PaneItem): string | undefined =>
  item.kind === "tasks" ? item.params?.["open"] : undefined;

/** The task page (任務頁), its list, or of it the task `id` (`taskShownIn`). */
export const taskPageAt = (id: string | undefined): PaneItem => taskPageWith({ open: id });

/** The files open in the panes not in use, hidden ones too, but for the one the pane in use has as well. */
export const useOpenBeside = (): ReadonlySet<NotePath> => {
  const { layout } = usePaneLayout();
  return useMemo(() => {
    const beside = new Set(filesIn(layout));
    const current = currentFile(layout);
    if (current !== undefined) beside.delete(current);
    return beside;
  }, [layout]);
};

const PaneContext = createContext<Pane | undefined>(undefined);

/** Around everything in a pane, its top bar included. */
export const PaneProvider = PaneContext.Provider;

/** What the pane this is in shows. */
export const usePaneItem = (): PaneItem =>
  shownIn(useContext(PaneContext) ?? panic("not in a pane"));

/** Which pane this is in. */
export const usePaneId = (): NodeId => (useContext(PaneContext) ?? panic("not in a pane")).id;

/** Whether the pane this is in is the one in use (正在用的窗格); renders again as that changes. */
export const usePaneInUse = (): boolean => {
  const id = useContext(PaneContext)?.id;
  return inUse(usePaneLayout().layout).id === id;
};

export type PaneSelf = {
  readonly id: NodeId;
  readonly inUse: () => boolean;
  /** Whether it was in use later than the pane `other`; so is any there is than one that is gone. */
  readonly usedAfter: (other: NodeId) => boolean;
};

/** The pane this is in, for what asks later: always the same, and renders nothing again. */
export const usePaneSelf = (): PaneSelf => {
  const panes = usePanesStore();
  const { id } = useContext(PaneContext) ?? panic("not in a pane");
  return useMemo(
    () => ({
      id,
      inUse: () => inUse(panes.now()).id === id,
      usedAfter: (other) => {
        const { used } = panes.now();
        const [at, itsPlace] = [used.indexOf(id), used.indexOf(other)];
        return at !== -1 && (itsPlace === -1 || at < itsPlace);
      },
    }),
    [panes, id],
  );
};

/** Whether what the pane this is in shows may take the focus as it comes on screen (`Panes.mayTakeFocus`), when asked. */
export const useMayTakeFocus = (): (() => boolean) => {
  const panes = usePanesStore();
  const id = (useContext(PaneContext) ?? panic("not in a pane")).id;
  return useCallback(() => panes.mayTakeFocus(id), [panes, id]);
};

/** Opens things, for who is in a pane there, and elsewhere in the one in use. */
export type Opening = {
  /** In place of what the pane shows, whether or not another pane shows it too. */
  readonly open: (item: PaneItem) => void;
  /** In a pane of its own on the right; without room for one a notice says so. */
  readonly openBeside: (item: PaneItem) => void;
  /** Whether there is room for that; a notice says so when there is none. */
  readonly checkRoomBeside: () => boolean;
  /** What the pane shows became `item`, a day its note say: that is in its place, with no entry on the history. */
  readonly turnInto: (item: PaneItem) => void;
  /** What the pane shows is gone: nothing is chosen in it. */
  readonly leave: () => void;
};

/** `Opening` for where this is; the same as long as that is. */
export const useOpening = (): Opening => {
  const panes = usePanesStore();
  const notices = useNotices();
  const id = useContext(PaneContext)?.id;
  return useMemo(() => {
    const sayNoRoom = () =>
      notices.show({ key: "no-room-beside", tone: "info", text: t(panesMessages.noRoom) });
    /** The pane this is about; the one in use for what is in none, or was in one closed since. */
    const here = (layout: PaneLayout): NodeId =>
      (id === undefined ? undefined : paneAt(layout, id)?.id) ?? inUse(layout).id;
    return {
      open: (item) => panes.open(item, id),
      openBeside: (item) => {
        if (!panes.openBeside(item, id)) sayNoRoom();
      },
      checkRoomBeside: () => {
        const hasRoom = panes.hasRoomBeside(id);
        if (!hasRoom) sayNoRoom();
        return hasRoom;
      },
      turnInto: (item) =>
        panes.change((layout) => show(layout, here(layout), item), { byApp: true }),
      leave: () => {
        const layout = panes.now();
        if (here(layout) === inUse(layout).id) panes.open({ kind: "start" }, id);
        else panes.change((last) => show(last, here(last), { kind: "start" }));
      },
    };
  }, [panes, notices, id]);
};
