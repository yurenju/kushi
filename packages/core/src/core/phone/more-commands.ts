import type { CommandName } from "../keyboard/index.ts";
import { type BarButton, barButtons } from "./bar-buttons.ts";
import type { PhonePage } from "./phone-page.ts";

/** What is done to the note open, in groups. */
const OF_NOTE: readonly (readonly CommandName[])[] = [
  ["repeatedWords", "foldAll", "unfoldAll"],
  ["renameNote", "editNoteTitle", "renameNoteFile", "moveNote", "changeHistory"],
  ["publishNote", "updateArticle", "unpublishArticle"],
  ["print"],
  ["deleteNote"],
];

/** What is done to the canvas (白板) open. */
const OF_CANVAS: readonly (readonly CommandName[])[] = [["renameNote", "moveNote"], ["deleteNote"]];

const OF_PAGE: Readonly<Partial<Record<PhonePage, readonly (readonly CommandName[])[]>>> = {
  note: OF_NOTE,
  mainNote: OF_NOTE,
  day: OF_NOTE,
  canvas: OF_CANVAS,
};

/** Where 前往 leads, in this order. */
const GO_TO: readonly CommandName[] = [
  "tasks",
  "week",
  "month",
  "browseFolders",
  "activityLog",
  "trash",
  "settings",
];

/** The command a button is, where 更多 leaves that out: it is there already. */
const BUTTON_OF: Readonly<Partial<Record<BarButton, CommandName>>> = {
  today: "today",
  search: "quickSwitcher",
  newNote: "newNote",
  newTask: "newTask",
  findCard: "findCard",
};

/** What 更多 lists of the commands. */
export type MoreCommands = {
  /** What is done to what the page shows. */
  readonly ofPage: readonly (readonly CommandName[])[];
  /** 前往. */
  readonly goTo: readonly CommandName[];
  /** All the others, for none to be only on a computer. */
  readonly others: readonly CommandName[];
};

/**
 * What 更多 lists on `page`, of the commands that are `there` now, those off
 * for now too. A command this knows nothing of is among the `others`.
 */
export const moreCommands = (page: PhonePage, there: readonly CommandName[]): MoreCommands => {
  const ofPage = (OF_PAGE[page] ?? []).map((group) =>
    group.filter((command) => there.includes(command)),
  );
  const goTo = GO_TO.filter((command) => there.includes(command));
  const elsewhere = new Set<CommandName | undefined>([
    ...ofPage.flat(),
    ...goTo,
    ...barButtons(page, false).map((button) => BUTTON_OF[button]),
  ]);
  return {
    ofPage: ofPage.filter((group) => group.length > 0),
    goTo,
    others: there.filter((command) => !elsewhere.has(command)),
  };
};
