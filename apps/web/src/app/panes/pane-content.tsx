import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { pageMessages } from "../routes/routes.messages.ts";
import { useFolderAddress } from "../shell/folder-address.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { FolderGone } from "../vault/folder-page.tsx";
import { PickANote } from "../vault/pick-a-note.tsx";
import { ActivityPage, NoteOrDay, SettingsPage, TaskPage } from "./pages.ts";
import { usePaneItem } from "./panes.tsx";

const NotFound = () => (
  <>
    <h1>{t(pageMessages.notFound)}</h1>
    <p>
      <Link to="/">{t(pageMessages.home)}</Link>
    </p>
  </>
);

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
    case "tasks":
      return <TaskPage />;
    case "settings":
      return <SettingsPage />;
    case "activity":
      return <ActivityPage />;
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
