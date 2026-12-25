import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts after a checkbox or a task line in a note. */
export const taskTagsMessages = defineMessages("task-tags", {
  offer: {
    about:
      "Faint button after a checkbox in a note, while the caret or the pointer is on its line: makes it a task",
    en: "+ Make a task",
  },
  offerLabel: {
    about: "aria-label of that button. {title}: the checkbox's text",
    en: "Make “{title}” a task",
  },
  dateLabel: {
    about:
      "aria-label of the date after a task line, a button that opens a choice of days. {day}: the date, as “Today” or “Mon, Dec 28”; {title}: the task's title",
    en: "{day}, date of “{title}”",
  },
});
