import type { Day } from "../tasks/index.ts";

/** What stands for the day in a template (範本), and is all that is replaced in it. */
const DATE = "{{date}}";

/** A checkbox linked to a task, up to its ID: the day's is a checkbox of its own, not that task. */
const TASK_LINK =
  /^([ \t>]*(?:[-*+]|\d+[.)])[ \t]+\[.\](?:[ \t].*)?)[ \t]\^t-[A-Za-z0-9-]+[ \t]*$/gm;

/** Whether what starts from `template` says the day. */
export const saysDay = (template: string): boolean => template.includes(DATE);

/** The text the daily note of `day` starts with, from `template`, the text of the note chosen as such. */
export const fromTemplate = (template: string, day: Day): string =>
  template.replaceAll(TASK_LINK, "$1").replaceAll(DATE, day);
