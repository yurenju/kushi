import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of the tags (標籤) of tasks: `#2026-12` in a title. */
export const tagsMessages = defineMessages("tags", {
  tags: {
    about: "aria-label of the list of tags to choose from, those the tasks have in their titles",
    en: "Tags",
  },
  tagOption: {
    about:
      "aria-label of a tag in that list. {tag}: the tag with its #, as “#home”; count: how many tasks with it are still to do",
    en: { one: "{tag}, {count} not done", other: "{tag}, {count} not done" },
  },
  showTagged: {
    about:
      "aria-label of a tag beside a task: a click lists the tasks that have it. {tag}: with its #",
    en: "Show only {tag}",
  },
  filter: {
    about:
      "Button beside the heading of the page with all tasks: opens the list of tags, to show the tasks of one. Also the name of that list’s dialog",
    en: "Filter by tag",
  },
  changeFilter: {
    about: "aria-label of that button once a tag is chosen. {tag}: that tag, with its #",
    en: "{tag}, change tag",
  },
  clearFilter: {
    about: "aria-label and tooltip of the × after the chosen tag: shows all tasks again",
    en: "Show all tasks",
  },
  search: {
    about: "Name and placeholder of the box over that list, which narrows it",
    en: "Search tags",
  },
  noTag: { about: "In place of that list when no tag has what is typed", en: "No such tag" },
  addTags: {
    about:
      "On a task’s own page, under its day, while it has no tags: a button that opens the list of tags to give it some",
    en: "Add tags",
  },
  changeTagsOf: {
    about:
      "aria-label of that button once the task has tags, which it shows. {tags}: they, each with its #, with spaces between them",
    en: "{tags}, change tags",
  },
  changeTags: {
    about: "Name of the dialog that button opens: the tags to put on the task or take off it",
    en: "Change tags",
  },
  findOrAdd: {
    about:
      "Name and placeholder of the box over the tags in that dialog: it narrows them, and what is typed can be added as a new tag",
    en: "Find or add a tag",
  },
  addTag: {
    about:
      "First in that list while what is typed is no tag yet: gives the task it. {tag}: what is typed, with its #",
    en: "Add {tag}",
  },
  addTagged: {
    about:
      "Placeholder of the box a new task is typed in, while only the tasks with one tag are shown. {tag}: that tag, with its #, which the new task gets too",
    en: "Add task, tagged {tag}",
  },
  noneTagged: {
    about: "In place of the tasks, when none has the tag chosen. {tag}: that tag, with its #",
    en: "No tasks tagged {tag}",
  },
  more: {
    about: "Under that list, when more tags match than it shows. {count}: how many more",
    en: {
      one: "{count} more. Type to narrow it down.",
      other: "{count} more. Type to narrow them down.",
    },
  },
});
