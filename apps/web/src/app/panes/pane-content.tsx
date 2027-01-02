import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { pageMessages } from "../routes/routes.messages.ts";
import { useFolderAddress } from "../shell/folder-address.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { afterPaint } from "../vault/after-paint.ts";
import { FolderGone } from "../vault/folder-page.tsx";
import { PickANote } from "../vault/pick-a-note.tsx";
import {
  ActivityPage,
  HistoryPage,
  MonthPage,
  NoteOrDay,
  SettingsPage,
  TaskPage,
  TrashPage,
  WeekPage,
} from "./pages.ts";
import { usePaneItem, usePanes } from "./panes.tsx";

const NotFound = () => (
  <>
    <h1>{t(pageMessages.notFound)}</h1>
    <p>
      <Link to="/">{t(pageMessages.home)}</Link>
    </p>
  </>
);

/** Says that the page beside it, which has nothing to read first, is on screen (`Panes.firstShown`). */
const Shown = () => {
  const panes = usePanes();
  useEffect(() => afterPaint(panes.firstShown), [panes]);
  return null;
};

/** What a pane shows of `item`: the one place that says which page a thing has. */
export const PaneContent = (props: {
  /** The folder page (目錄頁) for a folder that is there, in the phone layout; a computer has the file tree. */
  readonly folderPage: ReactNode;
}) => {
  const item = usePaneItem();
  const phone = usePhoneLayout();
  const folder = useFolderAddress(item);
  switch (item.kind) {
    // One page for both, so that the editor a note is made in stays as it is
    // while the pane goes from the day to the note.
    case "file":
    case "day":
      return <NoteOrDay />;
    case "week":
      return (
        <>
          <WeekPage />
          <Shown />
        </>
      );
    case "month":
      return (
        <>
          <MonthPage />
          <Shown />
        </>
      );
    case "tasks":
      return (
        <>
          <TaskPage />
          <Shown />
        </>
      );
    case "settings":
      return (
        <>
          <SettingsPage />
          <Shown />
        </>
      );
    case "trash":
      return (
        <>
          <TrashPage />
          <Shown />
        </>
      );
    case "history":
      return (
        <>
          <HistoryPage />
          <Shown />
        </>
      );
    case "activity":
      return (
        <>
          <ActivityPage />
          <Shown />
        </>
      );
    case "folder":
      if (folder?._tag === "Gone") return <FolderGone />;
      return phone ? props.folderPage : <PickANote />;
    // The phone layout has the list page in its place.
    case "start":
      return phone ? null : <PickANote />;
    case "notFound":
      return <NotFound />;
    default:
      return unreachable(item);
  }
};
