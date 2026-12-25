import { type ReactNode, useCallback, useRef } from "react";
import { isNote } from "@kushi/core/core/vault/index.ts";
import { type NodeId, type Pane, shownIn } from "@kushi/core/core/panes/index.ts";
import { AddButton } from "../canvas/add-button.tsx";
import { FindCardButton } from "../canvas/find-card.tsx";
import {
  type CommandActions,
  CommandActionsContext,
  OfferCommandsContext,
  runnable,
} from "../shell/commands.ts";
import { NoteMenu } from "../shell/note-menu.tsx";
import { useTopBarLetsGo } from "../shell/page-focus.ts";
import { PaneContent } from "./pane-content.tsx";
import { PaneScrollProvider, useScrollKeys, useScrollOf } from "./pane-scroll.ts";
import { fileOf, PaneProvider } from "./panes.tsx";

/**
 * A pane (窗格, AppShell in docs/design-system.md): its top bar, and under it
 * the page of what it shows, which scrolls with it alone. What is in it asks
 * `usePaneItem` and `usePaneScroll`, so that there can be several.
 */
export const PaneView = (props: {
  readonly pane: Pane;
  /** Whether it is the pane in use (正在用的窗格). */
  readonly used: boolean;
  /** What the commands do for what this pane shows. */
  readonly actions: CommandActions;
  /** Takes the commands the page in it offers of its own: 找卡片 on a canvas (白板). */
  readonly onOffer: (pane: NodeId, actions: CommandActions) => void;
  /** Typing goes on: the top bar fades out. */
  readonly immersed: boolean;
  /** Brings the top bar back, for the focus moving into it. */
  readonly onReveal: () => void;
  /** Where what it shows is, at the start of its top bar. */
  readonly where: ReactNode;
  /** The sync status, in the one top bar that has it. */
  readonly status: ReactNode;
  /** The folder page's ⋯. */
  readonly menu: ReactNode;
  /** The folder page (目錄頁), for a pane that shows a folder in the phone layout. */
  readonly folderPage: ReactNode;
}) => {
  const { pane, used, actions, onOffer } = props;
  const element = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  const topBar = useRef<HTMLElement>(null);
  const scroll = useScrollOf(element, page, topBar);
  useScrollKeys(element, used);
  useTopBarLetsGo(topBar);
  const file = fileOf(shownIn(pane));
  const findCard = runnable(actions, "findCard");
  const offer = useCallback(
    (offered: CommandActions) => onOffer(pane.id, offered),
    [onOffer, pane.id],
  );
  return (
    <PaneProvider value={pane}>
      <PaneScrollProvider value={scroll}>
        <div ref={element} className="pane" data-used={used}>
          <header
            ref={topBar}
            className="top-bar"
            data-immersed={props.immersed}
            data-scrolled={scroll.scrolled}
            onFocus={props.onReveal}
          >
            {props.where}
            {props.status}
            {props.menu}
            <AddButton actions={actions} />
            {findCard !== undefined && <FindCardButton onFind={findCard} />}
            {file !== undefined && isNote(file) && <NoteMenu note={file} actions={actions} />}
          </header>
          <main ref={page} className="app-main">
            <CommandActionsContext value={actions}>
              <OfferCommandsContext value={offer}>
                <PaneContent folderPage={props.folderPage} />
              </OfferCommandsContext>
            </CommandActionsContext>
          </main>
        </div>
      </PaneScrollProvider>
    </PaneProvider>
  );
};
