/**
 * The panes (窗格) of the vault open: how the main area is divided, what each
 * pane shows and which is in use (ADR 0025). It is the one source for the
 * note open now: the sidebar, the quick switcher, the commands and what
 * moves or deletes files ask here, not the address.
 */
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  inUse,
  onePane,
  open,
  type Pane,
  type PaneItem,
  type PaneLayout,
  sameItem,
  shownIn,
} from "@kushi/core/core/panes/index.ts";
import { type Day, isDay } from "@kushi/core/core/tasks/index.ts";
import { type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { addressOf, itemAt } from "./pane-address.ts";

export type Panes = {
  readonly layout: PaneLayout;
  /** The layout on screen at this moment, for what runs outside rendering. */
  readonly now: () => PaneLayout;
  /** Changes the layout, by a function that makes the next of the one there then. The address follows the pane in use. */
  readonly change: (next: (layout: PaneLayout) => PaneLayout) => void;
};

const PanesContext = createContext<Panes | undefined>(undefined);

/**
 * Keeps the layout of the vault open; another vault needs a new key. An
 * address opened, by a link, a command or going back, shows what it names in
 * the pane in use. Where the layout itself changed what that pane is or
 * shows, the address is put right in place, with no entry on the history.
 */
export const PanesProvider = (props: { readonly children: ReactNode }) => {
  const router = useRouter();
  const item: PaneItem = useRouterState({
    select: ({ matches }) => itemAt(matches),
    structuralSharing: true,
  });
  /** `addressed` is what the address last named: only another one opens anything. */
  const [state, setState] = useState(() => ({ layout: onePane(item), addressed: item }));
  if (!sameItem(state.addressed, item)) {
    setState({ layout: open(state.layout, inUse(state.layout).id, item), addressed: item });
  }
  const { layout, addressed } = state;

  const shownNow = useRef(layout);
  useLayoutEffect(() => {
    shownNow.current = layout;
  }, [layout]);

  const shown = shownIn(inUse(layout));
  useEffect(() => {
    if (sameItem(shown, addressed)) return;
    // On the way to another page already: that is where the person wants to be.
    if (router.latestLocation.href !== router.state.resolvedLocation?.href) return;
    void router.navigate({ ...addressOf(shown), replace: true });
  }, [router, shown, addressed]);

  const panes = useMemo(
    (): Panes => ({
      layout,
      now: () => shownNow.current,
      change: (next) =>
        setState((last) => {
          const changed = next(last.layout);
          return changed === last.layout ? last : { ...last, layout: changed };
        }),
    }),
    [layout],
  );
  return <PanesContext value={panes}>{props.children}</PanesContext>;
};

/** `raw` as a path in the vault; an address may have anything. */
const pathOf = (raw: string): NotePath | undefined => {
  const path = parseNotePath(raw);
  return path._tag === "Ok" ? path.value : undefined;
};

export const usePanes = (): Panes => useContext(PanesContext) ?? panic("no panes around this");

/** The file a pane that shows `item` has open: a note, a canvas (白板), or a path with nothing there. */
export const fileOf = (item: PaneItem): NotePath | undefined => {
  return item.kind === "file" ? pathOf(item.path) : undefined;
};

/** The file open in the pane in use: the current one, wherever only one can be. */
export const currentFile = (layout: PaneLayout): NotePath | undefined =>
  fileOf(shownIn(inUse(layout)));

/** The file open in the pane in use (`currentFile`); renders again as it changes. */
export const useCurrentFile = (): NotePath | undefined => currentFile(usePanes().layout);

/** The file, or the folder, the pane in use is at: the one whose place the file tree shows. */
export const useCurrentEntry = (): NotePath | undefined => {
  const item = shownIn(inUse(usePanes().layout));
  return item.kind === "folder" ? pathOf(item.path) : fileOf(item);
};

/** The day with no daily note yet that a pane that shows `item` is at. */
export const dayOf = (item: PaneItem): Day | undefined =>
  item.kind === "day" && isDay(item.day) ? item.day : undefined;

const PaneContext = createContext<Pane | undefined>(undefined);

/** Around everything in a pane, its top bar included. */
export const PaneProvider = PaneContext.Provider;

/** What the pane this is in shows. */
export const usePaneItem = (): PaneItem =>
  shownIn(useContext(PaneContext) ?? panic("not in a pane"));
