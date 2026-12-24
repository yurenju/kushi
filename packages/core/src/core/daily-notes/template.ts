import type { Day } from "../tasks/index.ts";

/** What stands for the day in a template (範本), and is all that is replaced in it. */
const DATE = "{{date}}";

/** The text the daily note of `day` starts with, from `template`, the text of the note chosen as such. */
export const fromTemplate = (template: string, day: Day): string => template.replaceAll(DATE, day);
