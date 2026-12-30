import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of tasks wherever they are listed: the task page, a daily note, a main note, quick add, and the tasks of a note's lines. */
export const tasksMessages = defineMessages("tasks", {
  title: { about: "Heading of the task page, and of the tasks in a daily note", en: "Tasks" },
  weekRange: {
    about: "Heading of the week shown. {from}, {to}: its first and last day, as “Dec 27”",
    en: "{from} – {to}",
  },
  previousWeek: { about: "aria-label of the button ‹ beside that heading", en: "Previous week" },
  thisWeek: { about: "Button that goes back to the week it is now", en: "This week" },
  nextWeek: { about: "aria-label of the button › beside that heading", en: "Next week" },
  previousMonth: {
    about: "aria-label of the button ‹ beside the name of the month shown",
    en: "Previous month",
  },
  thisMonth: { about: "Button that goes back to the month it is now", en: "This month" },
  nextMonth: { about: "aria-label of the button › beside the name of the month", en: "Next month" },
  dayWithTasks: {
    about:
      "aria-label of a day of the month shown. {date}: the day in full, with its day of the week, and how many events are on it if any, as “…, 2 events”; count: how many tasks are on it",
    en: { one: "{date}, {count} task", other: "{date}, {count} tasks" },
  },
  dayWithoutTasks: {
    about:
      "The same, of a day with no task and no event. {date}: the day in full, with its day of the week",
    en: "{date}, no tasks",
  },
  moreOnDay: {
    about:
      "Last line of a day of the month shown with no room for all its events and tasks: opens the day. count: how many are not shown",
    en: { one: "{count} more", other: "{count} more" },
  },
  openThisDay: {
    about: "Link under a month, beside the tasks of the day chosen in it: opens the day",
    en: "Open this day",
  },
  laterGroup: { about: "Heading on the task page of the tasks on a day after today", en: "Later" },
  undatedGroup: { about: "Heading on the task page of the tasks on no day", en: "No date" },
  finishedGroup: {
    about:
      "Heading on the task page of the done and cancelled tasks, a button that shows and hides them",
    en: "Finished",
  },
  groupLabel: {
    about:
      "aria-label of a group of tasks. {name}: its heading, as “Today” or “Tasks”; count: how many tasks in it are still to do",
    en: { one: "{name}, {count} not done", other: "{name}, {count} not done" },
  },
  separator: {
    about:
      "Between facts read out one after the other in the aria-label of a task's title, as in “Buy milk, has a description, edit title”",
    en: ", ",
  },

  openStatus: { about: "Status of a task still to do", en: "Not done" },
  doneStatus: { about: "Status of a task that was done", en: "Done" },
  cancelledStatus: { about: "Status of a task that was given up, not a button", en: "Cancelled" },
  cancelledTask: {
    about: "aria-label of the box of a cancelled task. {title}: the task's title",
    en: "{title}, cancelled",
  },
  doneOn: {
    about: "In the row of a done task: the day it was done. {date}: that day, short, as “Dec 22”",
    en: "Done {date}",
  },
  cancelledOn: {
    about:
      "In the row of a cancelled task: the day it was cancelled. {date}: that day, short, as “Dec 22”",
    en: "Cancelled {date}",
  },
  doneToday: { about: "In the row of a task done today", en: "Done today" },
  cancelledToday: { about: "In the row of a task cancelled today", en: "Cancelled today" },
  doneDate: {
    about:
      "Name of the day a task was done on: the label of its date field, and the heading of the days to choose from in the task's sheet on a phone",
    en: "Done on",
  },
  cancelledDate: { about: "The same for a cancelled task", en: "Cancelled on" },
  doneDateOf: {
    about:
      "aria-label of the button in a done task's row that opens a choice of the day it was done on. {day}: what the button shows, as “Done today” or “Done Dec 22”; {title}: the task's title",
    en: "{day}, change the day “{title}” was done",
  },
  cancelledDateOf: {
    about:
      "The same in a cancelled task's row. {day}: what the button shows, as “Cancelled today” or “Cancelled Dec 22”; {title}: the task's title",
    en: "{day}, change the day “{title}” was cancelled",
  },
  yesterday: {
    about: "Button and menu item: the task was done, or cancelled, the day before today",
    en: "Yesterday",
  },
  plannedDay: {
    about:
      "Menu item: the task was done, or cancelled, on the day it had been planned for, whose date is beside it",
    en: "The planned day",
  },
  plannedDayOn: {
    about: "The same as a button on a phone. {date}: that day, short, as “Dec 22”",
    en: "The planned day, {date}",
  },
  setFinishDay: {
    about: "Button beside the date field: the task was done, or cancelled, on the day in it",
    en: "Use this date",
  },

  addTask: {
    about:
      "Name and placeholder of the box a new task is typed in, and the title of the dialog it is in",
    en: "Add task",
  },
  add: { about: "Button that adds the task typed in the box above it", en: "Add" },
  enterAdds: { about: "Hint in quick add: what the Enter key does", en: "Enter to add" },
  addSubtask: {
    about: "Name and placeholder of the box a new subtask is typed in",
    en: "Add subtask",
  },

  setDate: {
    about: "Button beside a task with no date, and aria-label of the days to choose from",
    en: "Set a date",
  },
  setDateOf: {
    about: "aria-label of the button “Set a date” in a task's row. {title}: the task's title",
    en: "Set a date for “{title}”",
  },
  dateOf: {
    about:
      "aria-label of the button with the date in a task's row, which opens a choice of days. {day}: the date as the row has it, as “Today” or “Mon, Dec 28”; {title}: the task's title",
    en: "{day}, date of “{title}”",
  },
  draftDate: {
    about:
      "aria-label of the button with the date of the task being typed. {day}: the date, as “Today” or “Mon, Dec 28”",
    en: "Date: {day}",
  },
  chooseDate: {
    about:
      "Button and menu item that open a date field, after choices such as Today and Tomorrow, or Today and Yesterday",
    en: "Choose a date…",
  },
  chooseDateDialog: { about: "aria-label of the popover with a date field", en: "Choose a date" },
  noDate: { about: "Button and menu item that take a task's date away", en: "No date" },
  dateField: { about: "Label of the date field for a task", en: "Date" },
  setThisDay: {
    about: "Button beside the date field: puts the task on the day in it",
    en: "Set date",
  },

  menuOf: {
    about: "aria-label of the ⋯ button in a task's row, and of its menu",
    en: "Menu for this task",
  },
  actionsOf: {
    about: "aria-label of the list of actions in a task's sheet on a phone",
    en: "Actions for this task",
  },
  reopen: { about: "Menu item: a cancelled task is to be done again", en: "Mark as not done" },
  markCancelled: {
    about: "Menu item: the task will not be done, but is kept",
    en: "Mark as cancelled",
  },
  moveUnder: {
    about: "Menu item that opens a choice of the task this one goes under, as a subtask",
    en: "Move under…",
  },
  delete: { about: "Menu item: deletes the task", en: "Delete" },

  gone: {
    about:
      "Heading of a task's page on a phone when there is no such task, or it was deleted, maybe on another device",
    en: "This task no longer exists",
  },
  titleBox: { about: "aria-label of the box a task's title is edited in", en: "Task title" },
  description: { about: "aria-label of the text of a task's description", en: "Description" },
  addDescription: {
    about: "Placeholder where a task's description is written",
    en: "Add a description",
  },
  noDescription: {
    about: "In place of a task's description, when there is none and tasks cannot be changed",
    en: "No description",
  },
  hasDescription: {
    about:
      "aria-label of the mark after the title of a task that has a description, and part of the aria-label of the title",
    en: "has a description",
  },
  hasFolder: {
    about:
      "aria-label of the mark after the title of a task linked to a folder, and part of the aria-label of the title",
    en: "has a linked folder",
  },
  opensMainNote: {
    about: "Last part of the aria-label of a task's title: a click opens the task's main note",
    en: "open main note",
  },
  editTitle: {
    about: "Tooltip of a task’s title at the top of its main note: a click starts editing it",
    en: "Edit title",
  },
  editsTitle: {
    about: "Last part of the aria-label of a task's title: a click starts editing it",
    en: "edit title",
  },
  readsDescription: {
    about:
      "Last part of the aria-label of a task's title while tasks cannot be changed: a click shows its description",
    en: "read description",
  },

  subtasks: { about: "Heading of a task's subtasks, in its main note", en: "Subtasks" },
  openSubtasks: {
    about: "aria-label of the number beside the heading “Subtasks”: how many are still to do",
    en: { one: "{count} not done", other: "{count} not done" },
  },
  subtasksOf: {
    about:
      "aria-label of the list of a task's subtasks, and of the button that shows and hides it. {title}: the task's title",
    en: "Subtasks of “{title}”",
  },
  finishedSubtasks: {
    about: "Button that shows and hides a task's finished subtasks. count: how many there are",
    en: { one: "Finished {count}", other: "Finished {count}" },
  },
  finishedSubtasksOf: {
    about: "aria-label of the list of a task's finished subtasks. {title}: the task's title",
    en: "Finished subtasks of “{title}”",
  },
  progress: {
    about:
      "How many of a task's subtasks are done, in little room beside its title. {done}: how many are, {all}: of how many",
    en: "{done}/{all}",
  },
  progressLabel: {
    about:
      "aria-label of a task's progress. count: how many subtasks it has; {done}: how many of them are done",
    en: { one: "{count} subtask, {done} done", other: "{count} subtasks, {done} done" },
  },
  belongsTo: {
    about:
      "aria-label of the button under a subtask's title that opens the task above it. {path}: the titles of the tasks above, the topmost first",
    en: "Under “{path}”, open",
  },

  finishQuestion: {
    about:
      "Title of the question when a task with subtasks to do is checked as done. {title}: the task's title",
    en: "Finish “{title}”?",
  },
  cancelQuestion: {
    about:
      "Title of the question when a task with subtasks to do is marked as cancelled. {title}: the task's title",
    en: "Mark “{title}” as cancelled?",
  },
  openBelow: {
    about: "Text of that question. count: how many tasks under it are still to do",
    en: { one: "It has {count} unfinished subtask.", other: "It has {count} unfinished subtasks." },
  },
  finishOnlyThis: {
    about: "Answer: only the task itself is done, its subtasks stay to do",
    en: "Finish only this one",
  },
  finishCancelsBelow: {
    about: "Answer: the task is done, and its unfinished subtasks are cancelled",
    en: "Finish and cancel subtasks",
  },
  finishAll: {
    about: "Answer: the task and its unfinished subtasks are done",
    en: "Finish them all",
  },
  cancelOnlyThis: {
    about: "Answer: only the task itself is cancelled, its subtasks stay to do",
    en: "Cancel only this one",
  },
  cancelAll: {
    about: "Answer: the task and its unfinished subtasks are cancelled",
    en: "Cancel them all",
  },

  moveTitle: {
    about:
      "Title of the dialog that asks which task this one goes under. {title}: the title of the task being moved",
    en: "Move “{title}” under…",
  },
  moveFilter: {
    about: "Placeholder of that dialog's box, which narrows the list of tasks",
    en: "Filter by task title",
  },
  underNone: {
    about: "First choice in that dialog: the task goes under no other",
    en: "Not under any task",
  },
  currentPlace: { about: "Beside the choice in that dialog where the task is now", en: "Current" },
  move: { about: "Button of that dialog", en: "Move" },
  movedOut: {
    about: "Notice after a task was taken out from under another. {title}: its title",
    en: "Moved “{title}” out. It’s no longer under any task",
  },
  movedUnder: {
    about:
      "Notice after a task was put under another. {title}: its title; {parent}: that of the other",
    en: "Moved “{title}” under “{parent}”",
  },

  undo: { about: "Button of a notice: takes back what was just done to a task", en: "Undo" },
  notUndone: {
    about: "Notice when undo did nothing. {title}: the task's title",
    en: "“{title}” wasn’t restored. Tasks can’t be changed right now.",
  },
  deleted: {
    about: "Notice after a task was deleted, beside a button to undo it. {title}: its title",
    en: "Deleted “{title}”",
  },
  deletedWithBelow: {
    about:
      "Notice after a task was deleted with the tasks under it. {title}: its title; count: how many were under it",
    en: {
      one: "Deleted “{title}” and {count} subtask",
      other: "Deleted “{title}” and {count} subtasks",
    },
  },
  backWithoutFolder: {
    about:
      "Notice when a deleted task was brought back, but not its link to a folder. {title}: its title; {folder}: the folder; {other}: the title of the task linked to it now",
    en: "“{title}” is back, but without its folder: “{folder}” is linked to “{other}” now.",
  },

  undatedTag: {
    about:
      "After the text of a note's task line: its task is on no day. A button that opens a choice of days",
    en: "No date",
  },
  makeTask: {
    about:
      "aria-label of the menu that makes a note's checkbox a task, on the day chosen in it. {title}: the checkbox's text",
    en: "Make “{title}” a task",
  },
  dateMenuOf: {
    about:
      "aria-label of the menu of a note's task line, with days to choose from. {title}: the task's title",
    en: "Date of “{title}”",
  },
  backToCheckbox: {
    about: "Menu item of a note's task line: the task is deleted, and the line stays as a checkbox",
    en: "Turn back into a checkbox",
  },

  reading: {
    about:
      "In place of the tasks while they are being read, and why nothing can be done with them yet",
    en: "Loading tasks…",
  },
  notRead: {
    about: "Why there are no tasks, beside a button to try again",
    en: "Can’t load the tasks.",
  },
  newerUnreadable: {
    about: "Why there are no tasks: the file is of a newer version of Kushi",
    en: "The tasks here were saved by a newer version of Kushi, which this version can’t read. Update Kushi to use them.",
  },
  newerReadOnly: {
    about: "Why tasks cannot be changed: the file is of a newer version of Kushi",
    en: "The tasks here were saved by a newer version of Kushi and can only be viewed for now. Update Kushi to change them.",
  },
  notSaved: {
    about: "Notice when changes to tasks could not be written, beside a button to try again",
    en: "The changes to your tasks weren’t saved.",
  },
  discard: {
    about: "Button of that notice, when trying again cannot help: the changes are given up",
    en: "Discard changes",
  },
  keptInCopy: {
    about:
      "Notice when the tasks file was changed elsewhere in a way that cannot be merged. {copy}: the file the tasks here were saved in instead",
    en: "The tasks file was changed elsewhere, and tasks can’t be changed now. The tasks from here were saved as “{copy}”.",
  },
});
