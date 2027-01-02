import { type ReactNode, type RefObject, useId, useRef, useState } from "react";
import { commandNames } from "@kushi/core/core/keyboard/index.ts";
import {
  type BarButton,
  barButtons,
  moreCommands,
  type PhonePage,
} from "@kushi/core/core/phone/index.ts";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import {
  isCanvas,
  isNote,
  nameOf,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { CalendarIcon, EditIcon, MoreIcon, PlusIcon, SearchIcon, TasksIcon } from "../icons.tsx";
import { useNotices } from "../notice/notices.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { fileOf, taskShownIn, usePaneItem } from "../panes/panes.tsx";
import { type Published, publishedItems, useCopyAddress } from "../publishing/published.tsx";
import { useMainNoteOf } from "../tasks/main-note.ts";
import { useMayBeThere } from "../vault/may-be-there.ts";
import { useTitlesNow } from "../vault/note-titles.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useDailyNoteDay } from "../vault/use-daily-note-day.ts";
import { NoteLength } from "../vault/word-count.tsx";
import { BottomSheet } from "./bottom-sheet.tsx";
import { commandTitle } from "./command-title.ts";
import { type CommandActions, runnable } from "./commands.ts";
import { useFolderAddress } from "./folder-address.ts";
import { commandItem, SheetMenu } from "./menu-button.tsx";
import { onceEvenDoubleClicked } from "./once-even-double-clicked.ts";
import { useTopBarLetsGo } from "./page-focus.ts";
import type { PageMenu } from "./page-menu.ts";
import { phoneBarMessages } from "./phone-bar.messages.ts";
import { sidebarMessages } from "./sidebar.messages.ts";
import { OutlineButton } from "./outline-button.tsx";
import { TodayLink } from "./today.tsx";
import "../styles/phone-bar.css";

/** Which page the phone layout shows, for its buttons. */
const usePhonePage = (item: PaneItem): PhonePage => {
  const mayBeThere = useMayBeThere();
  const folder = useFolderAddress(item);
  const file = fileOf(item);
  const note = file !== undefined && isNote(file) ? file : undefined;
  const isDaily = useDailyNoteDay(note) !== undefined;
  const isMain = useMainNoteOf(note)._tag === "Of";
  switch (item.kind) {
    case "start":
      return "list";
    case "tasks":
      return taskShownIn(item) === undefined ? "tasks" : "task";
    case "file":
      if (file === undefined || !mayBeThere(file)) return "other";
      if (isCanvas(file)) return "canvas";
      if (note === undefined) return "other";
      return isMain ? "mainNote" : isDaily ? "day" : "note";
    case "folder":
      return folder?._tag === "Gone" ? "other" : "folder";
    case "day":
    case "week":
    case "month":
      return item.kind;
    case "settings":
    case "activity":
    case "history":
    case "trash":
    case "notFound":
      return "other";
    default:
      return unreachable(item);
  }
};

/**
 * 底部按鈕 (docs/design-system.md): the buttons that float over the bottom of
 * every page of the phone layout, those the page has (`barButtons`), each
 * in the same place on every page that has it. `actions` are what the
 * commands do for what the page shows.
 */
export const PhoneBar = (props: {
  readonly actions: CommandActions;
  /** Where the note open is published (發布); undefined when it is not. */
  readonly published: Published | undefined;
  /** What the page offers that no command does, asked as 更多 opens. */
  readonly pageMenu: () => PageMenu | undefined;
  /** 更多, for what is started there and gives the focus back. */
  readonly moreButton: RefObject<HTMLButtonElement | null>;
  /** Whether texts are read here until they are asked to be written in (`useReads`). */
  readonly reads: boolean;
  /** Begins writing in the page's text; undefined while it cannot be written in. */
  readonly onWrite: (() => void) | undefined;
  /** It is written in: no button is there until that is over. */
  readonly writing: boolean;
  /** Scrolled away while the page is read: what floats over it goes down to where it was. */
  readonly away: boolean;
  /** Typing goes on, or that is so: it fades out, as the top bar does. */
  readonly immersed: boolean;
  readonly onReveal: () => void;
}) => {
  const { actions } = props;
  const { clock } = useSaving();
  const item = usePaneItem();
  const shown = usePhonePage(item);
  const bar = useRef<HTMLElement>(null);
  useTopBarLetsGo(bar);
  const notices = useNotices();
  const sayWhyOff = (text: string) => notices.show({ key: "button-off", tone: "info", text });

  const button = (key: BarButton): ReactNode => {
    switch (key) {
      case "today":
        return (
          <TodayLink key={key} clock={clock} className="phone-bar-button">
            <CalendarIcon />
            {t(sidebarMessages.today)}
          </TodayLink>
        );
      case "tasks":
        return (
          <PaneLink key={key} item={{ kind: "tasks" }} className="phone-bar-button">
            <TasksIcon />
            {t(sidebarMessages.tasks)}
          </PaneLink>
        );
      case "findCard":
        return (
          <button
            key={key}
            type="button"
            className="phone-bar-button"
            // An empty canvas has none.
            aria-disabled={runnable(actions, "findCard") === undefined || undefined}
            onClick={
              runnable(actions, "findCard") ?? (() => sayWhyOff(t(phoneBarMessages.noCards)))
            }
          >
            <SearchIcon />
            {t(phoneBarMessages.findCard)}
          </button>
        );
      case "search":
        return (
          <button
            key={key}
            type="button"
            className="phone-bar-button"
            aria-haspopup="dialog"
            onClick={() => runnable(actions, "quickSwitcher")?.()}
          >
            <SearchIcon />
            {t(sidebarMessages.search)}
          </button>
        );
      case "newNote":
      case "newTask":
        return (
          <button
            // One that stays from page to page.
            key="add"
            type="button"
            className="phone-bar-button"
            // Said in full: a new what.
            aria-label={commandTitle(key)}
            {...onceEvenDoubleClicked(() => runnable(actions, key)?.())}
          >
            <PlusIcon />
            {t(phoneBarMessages.add)}
          </button>
        );
      case "outline":
        return <OutlineButton key={key} file={fileOf(item)} />;
      case "edit":
        return (
          <button
            key={key}
            type="button"
            className="phone-bar-button"
            aria-disabled={props.onWrite === undefined || undefined}
            // At once: an iPhone brings its keyboard only for a focus given in the tap itself.
            onClick={() => {
              if (props.onWrite === undefined) sayWhyOff(t(phoneBarMessages.nothingToEdit));
              else props.onWrite();
            }}
          >
            <EditIcon />
            {t(phoneBarMessages.edit)}
          </button>
        );
      case "more":
        return <MoreButton key={key} page={shown} file={fileOf(item)} {...props} />;
      default:
        return unreachable(key);
    }
  };

  return (
    <nav
      ref={bar}
      className="phone-bar"
      aria-label={t(phoneBarMessages.label)}
      data-immersed={props.immersed}
      data-writing={props.writing}
      data-away={props.away || undefined}
      onFocus={props.onReveal}
    >
      {barButtons(shown, props.reads).map(button)}
    </nav>
  );
};

/** 更多: a Bottom Sheet with all that can be done on the page, and then where else to go. */
const MoreButton = (props: {
  readonly page: PhonePage;
  readonly file: NotePath | undefined;
  readonly actions: CommandActions;
  readonly published: Published | undefined;
  readonly pageMenu: () => PageMenu | undefined;
  readonly moreButton: RefObject<HTMLButtonElement | null>;
}) => {
  const { page, file, actions, moreButton } = props;
  const id = useId();
  const titles = useTitlesNow();
  const copyAddress = useCopyAddress();
  /** What the page offered as it was opened; undefined while it is closed. */
  const [opened, setOpened] = useState<{ readonly pageMenu: PageMenu | undefined }>();
  const { ofPage, goTo, others } = moreCommands(
    page,
    commandNames.filter((command) => actions[command] !== undefined),
  );
  const itemsOf = (commands: typeof goTo) =>
    commands.flatMap((command) => commandItem(command, actions));
  const isNotePage = page === "note" || page === "mainNote" || page === "day";
  const title =
    opened?.pageMenu?.title ??
    (file === undefined || page === "other"
      ? undefined
      : isNotePage
        ? (titles.of(file) ?? withoutNoteExtension(nameOf(file)))
        : nameOf(file));
  return (
    <>
      <button
        ref={moreButton}
        id={id}
        type="button"
        className="phone-bar-button"
        aria-haspopup="dialog"
        aria-expanded={opened !== undefined}
        onClick={() => setOpened({ pageMenu: props.pageMenu() })}
      >
        <MoreIcon />
        {t(phoneBarMessages.more)}
      </button>
      {opened !== undefined && (
        <BottomSheet
          label={t(phoneBarMessages.more)}
          title={title}
          opener={moreButton}
          onClose={() => setOpened(undefined)}
        >
          {(close) => (
            <SheetMenu
              about={isNotePage && file !== undefined ? <NoteLength /> : undefined}
              top={props.published && publishedItems(props.published, copyAddress)}
              groups={[
                ...(opened.pageMenu?.groups ?? []),
                ...ofPage.map(itemsOf),
                { heading: t(phoneBarMessages.goTo), items: itemsOf(goTo) },
                itemsOf(others),
              ]}
              labelledBy={id}
              close={close}
            />
          )}
        </BottomSheet>
      )}
    </>
  );
};
