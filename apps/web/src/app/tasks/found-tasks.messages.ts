import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The list of existing tasks under the box a new one is typed in, in a daily note. */
export const foundTasksMessages = defineMessages("found-tasks", {
  label: {
    about:
      "aria-label of the list that comes up while a new task is typed in a daily note: the tasks there are already that match, to put one of them on that day instead",
    en: "Existing tasks",
  },
  add: {
    about:
      "First choice in that list: adds what was typed as a new task. <how> is shown faint; {title}: what was typed",
    en: "<how>Add</how> “{title}”",
  },
  undated: {
    about: "In that list, where the others have their day: the task is on no day",
    en: "No date",
  },
  listed: {
    about:
      "In that list, where the others have their day: the task is among the tasks of this daily note already",
    en: "On this list",
  },
  below: {
    about:
      "In that list on a phone: button beside a task that goes to its subtasks, with › after it. count: how many are still to do",
    en: { one: "{count} subtask", other: "{count} subtasks" },
  },
  seeBelow: {
    about:
      "aria-label of the button that shows the subtasks of a task in that list. {title}: the task's title",
    en: "Show the subtasks of “{title}”",
  },
  hideBelow: {
    about:
      "aria-label of the same button once they are shown: hides them. {title}: the task's title",
    en: "Hide the subtasks of “{title}”",
  },
  seeAbove: {
    about:
      "aria-label of the button under a subtask in that list, which shows the task it is under. {title}: that task's title",
    en: "Show “{title}”, one level up",
  },
  results: {
    about:
      "In that list on a phone, after ‹ at the top: button that goes back to the tasks found by what was typed",
    en: "Search results",
  },
  backToResults: { about: "aria-label of that button", en: "Back to the search results" },
  backTo: {
    about:
      "aria-label of the same button when it goes back to another task and its subtasks, whose title it shows. {title}: that title",
    en: "Back to “{title}”",
  },
  under: {
    about:
      "Read out with a task in that list: the tasks it is under. {path}: their titles, the topmost first, as “Move / Pack the kitchen”",
    en: "under “{path}”",
  },
  hasBelow: {
    about:
      "Read out with a task in that list whose subtasks are not shown. count: how many are still to do",
    en: { one: "{count} subtask, hidden", other: "{count} subtasks, hidden" },
  },
  showsBelow: {
    about: "The same once they are shown under it",
    en: { one: "{count} subtask, shown", other: "{count} subtasks, shown" },
  },

  hintChoose: {
    about:
      "Hint at the foot of that list, after the key ↓, while nothing in it is chosen: goes to the existing tasks",
    en: "choose an existing task",
  },
  hintToday: {
    about: "Hint after the key Enter: the chosen task is put on today",
    en: "do it today",
  },
  hintThisDay: {
    about: "The same in the daily note of another day: the task is put on that day",
    en: "do it this day",
  },
  hintGoTo: {
    about: "The same for a task that is on the list of the day already: goes to it there",
    en: "go to it on the list",
  },
  hintSeeBelow: {
    about: "Hint after the key →: shows the subtasks of the chosen task",
    en: "show subtasks",
  },
  hintHideBelow: {
    about: "Hint after the key ←: hides the subtasks of the chosen task",
    en: "hide subtasks",
  },
  hintToParent: {
    about: "Hint after the key ←: chooses the task over the chosen one, which is a subtask of it",
    en: "to its parent",
  },
  hintSeeAbove: {
    about: "Hint after the key ←: shows the task the chosen one is under",
    en: "one level up",
  },
  hintBack: {
    about: "Hint after the key Esc: hides all subtasks and parents shown since",
    en: "back to the results",
  },

  plannedToday: {
    about:
      "Notice after an existing task that was on no day was put on today, beside a button to undo it. {title}: its title",
    en: "“{title}” is now on today’s list",
  },
  plannedTodayFrom: {
    about:
      "The same for one that was on another day. {title}: its title; {before}: that day, short, as “Dec 28”",
    en: "“{title}” is now on today’s list. It was on {before}",
  },
  plannedOn: {
    about:
      "The same for another day than today. {title}: its title; {day}: the day it is on now, short, as “Dec 30”",
    en: "“{title}” is now on {day}",
  },
  plannedOnFrom: {
    about:
      "The same for one that was on another day. {title}: its title; {day}: the day it is on now, {before}: the day it was on, both short",
    en: "“{title}” is now on {day}. It was on {before}",
  },
});
