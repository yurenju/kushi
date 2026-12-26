// The MCP tools for tasks (任務): an agent finds, adds and changes them
// without knowing how the tasks file keeps them.
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  cleanTitle,
  type Day,
  emptyTasksFile,
  findTasks,
  isDay,
  type LocalMoment,
  parseTasksFile,
  type TaskEdit,
  type TaskQuery,
  type TasksFile,
  taskStorePath,
  tagOf,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import { isInDotEntry, type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { isMoment } from "@kushi/core/lib/moment/index.ts";
import {
  type AsyncResult,
  err,
  fail,
  gen,
  ok,
  type Result,
  unreachable,
} from "@kushi/core/lib/result/index.ts";
import { actorOf } from "../access/access.ts";
import { IDEMPOTENCY_KEY_RULE, isIdempotencyKey } from "../api/append.ts";
import {
  OPEN_BELOW,
  parentThere,
  problemOf,
  summariesIn,
  type TaskAuthor,
  type TaskOutcome,
  type TaskProblem,
  tasksTextInR2,
  type TaskUpdate,
} from "../vault/tasks.ts";
import {
  failure,
  grantedName,
  type McpGrant,
  openVault,
  success,
  type VaultStub,
} from "./grant.ts";
import { VAULT_ID } from "./notes.ts";

/** How many tasks `list_tasks` gives when not told, and at most. */
const LIMIT = { usual: 100, most: 500 };

/** What to do when the list is cut off. */
const NARROW = `ask for fewer days, a shorter time or one status, or raise \`limit\` (up to ${LIMIT.most}).`;

const STATUS = z.enum(["open", "done", "cancelled"]);

/** Said by every tool that takes a day: the server cannot tell the user's day from its own. */
const DAYS =
  "Days are `YYYY-MM-DD` on the user's local date. If you run where the clock is in another " +
  "time zone (UTC, say) and do not know the user's, ask before you work out today.";

/** Said by the tools that give or change a description someone may have written. */
const DESCRIPTIONS =
  "A task's `description` is Markdown, and what is in it may be the user's own words: do not " +
  "rewrite or remove any of it unless the user asks. Add to it by sending what it was with yours.";

/** Said by the tools that give or change a task with a folder: where its description is, and whose it is. */
const MAIN_NOTES =
  "A task may be linked to a `folder`, which holds its notes and files: then its description is " +
  "the main note there, `mainNote` (`README.md`), read with read_note and changed with write_note " +
  "or append_note. That too has the user's own words: do not rewrite or remove any of it unless " +
  "the user asks. A checkbox written there is only text, no task: to add a subtask, use add_task " +
  "with `parent`. A `description` it has all the same was written on another device since: " +
  "update_task with its `folder` again moves that to the main note too.";

/** Said by every tool: where a task's tags are. */
const TAGS =
  "A task's tags are written in its `title`, each a `#` and a word after a space, as " +
  "`#2026-12` in `Fix the bike #2026-12`; only digits, as `#593`, are no tag. There is nothing " +
  "else to set: to add, change or remove one, change the `title`, and keep the rest of it.";

/** The arguments do not go together, or are not what they should be; `message` says which. */
class InvalidTaskArguments {
  readonly _tag = "InvalidTaskArguments";
  constructor(readonly message: string) {}
}

const invalid = (message: string): CallToolResult => failure({ error: "invalid_request" }, message);

/** The day `raw` is, when the argument `name` was given. */
const dayOf = (
  name: string,
  raw: string | undefined,
): Result<Day | undefined, InvalidTaskArguments> =>
  raw === undefined || isDay(raw)
    ? ok(raw)
    : err(new InvalidTaskArguments(`\`${name}\` is a date in the calendar, as \`2026-12-24\`.`));

/** How far the clock of the time zone that ends `raw`, a moment, is ahead of UTC. */
const offsetOf = (raw: string): number => {
  const [, sign, hours, minutes] = /([+-])(\d{2}):(\d{2})$/.exec(raw) ?? [];
  return (sign === "-" ? -1 : 1) * (Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * 60_000;
};

/** The moment `raw` is, and where, when the argument `name` was given. */
const momentOf = (
  name: string,
  raw: string | undefined,
): Result<LocalMoment | undefined, InvalidTaskArguments> => {
  if (raw === undefined) return ok(undefined);
  // Date.parse takes 02-30 for 03-02.
  return isMoment(raw) && isDay(raw.slice(0, 10))
    ? ok({ at: new Date(raw), offset: offsetOf(raw) })
    : err(
        new InvalidTaskArguments(
          `\`${name}\` is a time with its time zone, as \`2026-12-24T00:00:00+08:00\`.`,
        ),
      );
};

type ListArguments = {
  readonly tag?: string | undefined;
  readonly status?: readonly TaskStatus[] | undefined;
  readonly parent?: string | undefined;
  readonly day_from?: string | undefined;
  readonly day_to?: string | undefined;
  readonly undated?: boolean | undefined;
  readonly finished_from?: string | undefined;
  readonly finished_before?: string | undefined;
};

const queryOf = (given: ListArguments): Result<TaskQuery, InvalidTaskArguments> =>
  gen(function* () {
    const dayFrom = yield* dayOf("day_from", given.day_from);
    const dayTo = yield* dayOf("day_to", given.day_to);
    const finishedFrom = yield* momentOf("finished_from", given.finished_from);
    const finishedBefore = yield* momentOf("finished_before", given.finished_before);
    const tag = given.tag === undefined ? undefined : tagOf(given.tag);
    if (given.tag !== undefined && tag === undefined) {
      return yield* fail(
        new InvalidTaskArguments(
          "`tag` is one tag, as `2026-12` or `#2026-12`: letters, digits, emoji, `-`, `_` and `/`, not only digits.",
        ),
      );
    }
    const { undated } = given;
    if (undated === true && (dayFrom !== undefined || dayTo !== undefined)) {
      return yield* fail(
        new InvalidTaskArguments("`undated` does not go with `day_from` or `day_to`."),
      );
    }
    const ofFinished = finishedFrom !== undefined || finishedBefore !== undefined;
    if (ofFinished && given.status?.includes("open") === true) {
      return yield* fail(
        new InvalidTaskArguments(
          "An open task was not finished: with `finished_from` or `finished_before`, `status` is `done`, `cancelled` or both.",
        ),
      );
    }
    const usual: readonly TaskStatus[] = [
      ...(ofFinished ? [] : ["open" as const]),
      ...(ofFinished || given.parent !== undefined ? ["done" as const, "cancelled" as const] : []),
    ];
    return {
      status: given.status ?? usual,
      parent: given.parent,
      tag,
      dayFrom,
      dayTo,
      undated,
      finishedFrom,
      finishedBefore,
    };
  });

/** Why the tasks were not read or changed as asked, and what to do about it. */
const messageOf = (why: TaskProblem): string => {
  switch (why.error) {
    case "unreadable_tasks_file":
      return (
        `The vault's tasks file, "${taskStorePath}", cannot be read as tasks, and was left as it is. ` +
        "Tell the user: an older version of it may be put back from its history."
      );
    case "newer_tasks_file":
      return (
        `The vault's tasks file, "${taskStorePath}", was written by a newer Kushi than this server, ` +
        "which cannot change it. Tell the user to update the server."
      );
    case "invalid_request":
      return (
        "To change the `description`, give the task's `version` from list_tasks too, so that " +
        "nothing the user wrote since you read it is lost."
      );
    case "version_conflict":
      return (
        "The task's description was changed since you read it, and nothing was changed now. " +
        "`description` is what it is, at `version`: work your change into that, and send it again."
      );
    case "not_finished":
      return (
        "The task is open, so there is no day it was finished on. Nothing was changed. Give " +
        "`finished_on` with a `status` of `done` or `cancelled`, if it is finished."
      );
    case "not_found":
      return "There is no task with that `id`, or it was deleted. Find it with list_tasks.";
    case "already_exists":
      return `Something else is where the vault's tasks file goes, "${taskStorePath}".`;
    case "too_large":
      return (
        `With this the vault's tasks file, "${taskStorePath}", would be larger than it may be, or it ` +
        "already is; nothing was changed. Shorten a long title or description, or else tell the user."
      );
    case "described_by_main_note":
      return why.mainNote === null
        ? `The task is linked to the folder "${why.folder}", so its description is the main note ` +
            "there, but it has none of its own in that folder. Nothing was changed. Link the task again with " +
            "`folder`, or unlink it with `folder` null."
        : `The task is linked to the folder "${why.folder}", so its description is the note ` +
            `"${why.mainNote}". Nothing was changed. Read that with read_note, and change it with ` +
            "write_note or append_note; leave the user's own words as they are unless they ask.";
    case "open_tasks_below":
      return (
        "Nothing was changed: tasks below this one are still open. Ask the user what becomes of " +
        "them, then send it again with `open_tasks_below`: `mark_done` (not to cancel it), " +
        `\`cancel\` or \`leave_open\`. They are:\n${why.tasks
          .map(({ id, title }) => `- ${title} (${id})`)
          .join("\n")}`
      );
    case "parent_not_found":
      return "There is no task with the ID given as `parent`, or it was deleted. Find it with list_tasks.";
    case "parent_below_task":
      return (
        "A task cannot be under itself, or under one that is below it. Nothing was changed. " +
        "Choose another `parent`, or move that one out first."
      );
    case "parent_finished":
      return (
        "The task given as `parent` is done or cancelled. Nothing was changed. Choose an open " +
        "one, or set that one's `status` to `open` first, if the user agrees."
      );
    case "folder_linked":
      return (
        `The folder is linked to another task already, "${why.task.title}" (${why.task.id}): each ` +
        "has its own. Nothing was changed. Choose another folder, or unlink it from that task " +
        "with `folder` null, if the user agrees."
      );
    case "path_taken":
      return `Something else is at "${why.path}", in the way of the folder or its main note. Nothing was changed. Choose another \`folder\`.`;
    case "similar_name":
      return (
        `There is "${why.path}" already, the same name but for the case or width of its letters. ` +
        "Nothing was changed. Write it that way if it is the one meant, or else choose another name."
      );
    case "not_text":
      return (
        `"${why.path}", the main note or the template of a new one, is not UTF-8 text. Nothing was ` +
        "changed. Tell the user."
      );
    case "today_needed":
      return (
        "The user's template for main notes has the day in it. Nothing was changed. Send it again " +
        "with `today`, the user's local date; ask if you do not know it."
      );
    case "main_note_too_large":
      return `With the task's description, "${why.path}" would be larger than a note may be. Nothing was changed. Tell the user.`;
    case "unreadable_settings_file":
      return (
        "The vault's settings, which say what a new main note starts from, cannot be read. " +
        "Nothing was changed. Tell the user, or link a folder that has a `README.md`."
      );
    case "newer_settings_file":
      return (
        "The vault's settings, which say what a new main note starts from, were written by a " +
        "newer Kushi than this server. Nothing was changed. Tell the user to update the server, " +
        "or link a folder that has a `README.md`."
      );
    default:
      return unreachable(why);
  }
};

/** `why`, as a tool's answer. */
const problem = (why: TaskProblem): CallToolResult => failure(why, messageOf(why));

/** The text of the tasks file, from R2 when it is too large for the vault; undefined when there is none. */
const tasksText = async (
  grant: McpGrant,
  vault: VaultStub,
): AsyncResult<string | undefined, TaskProblem> => {
  const read = await vault.read(taskStorePath);
  if (read._tag === "Err") return ok(undefined);
  const { hash, text } = read.value;
  return text === null ? tasksTextInR2(grant.env.ATTACHMENTS, hash) : ok(text);
};

/** The tasks to look at: also what this Kushi can make of a newer one's. */
const readTasks = async (
  grant: McpGrant,
  vault: VaultStub,
): AsyncResult<TasksFile, TaskProblem> => {
  const text = await tasksText(grant, vault);
  if (text._tag === "Err") return text;
  if (text.value === undefined) return ok(emptyTasksFile);
  const parsed = parseTasksFile(text.value);
  if (parsed._tag === "Ok") return parsed;
  const { error } = parsed;
  return error._tag === "NewerTasksFile" && error.file !== undefined
    ? ok(error.file)
    : err(problemOf(error));
};

/** Changes the tasks of vault `id` with `change`, when the grant may. */
const changing = async (
  grant: McpGrant,
  id: string,
  change: (vault: VaultStub, author: TaskAuthor) => Promise<TaskOutcome>,
): Promise<CallToolResult> => {
  const opened = await openVault(grant, id, "write");
  if ("refusal" in opened) return opened.refusal;
  const author = { actor: actorOf(grant.credential), clientName: await grantedName(grant) };
  const outcome = await change(opened.vault, author);
  return outcome._tag === "Ok" ? success(outcome.value) : problem(outcome.error);
};

/** The title `raw` makes. */
const titleOf = (raw: string): Result<string, InvalidTaskArguments> => {
  const title = cleanTitle(raw);
  return title === undefined ? err(new InvalidTaskArguments("`title` is blank.")) : ok(title);
};

type UpdateArguments = {
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly version?: string | undefined;
  readonly day?: string | null | undefined;
  readonly status?: TaskStatus | undefined;
  readonly finished_on?: string | undefined;
  readonly parent?: string | null | undefined;
  readonly folder?: string | null | undefined;
  readonly open_tasks_below?: (typeof OPEN_BELOW)[number] | undefined;
  readonly today?: string | undefined;
};

/** The folder `raw` names, one there is or one to make. */
const folderOf = (raw: string): Result<NotePath, InvalidTaskArguments> => {
  const path = parseNotePath(raw);
  const isFolder =
    path._tag === "Ok" &&
    !isInDotEntry(path.value) &&
    path.value.split("/").every((name) => name.trim() !== "");
  return isFolder
    ? path
    : err(
        new InvalidTaskArguments(
          '`folder` is the path of a folder in the vault, as "projects/garden": no `/` at either ' +
            "end, and no name in it that is blank or starts with a dot.",
        ),
      );
};

/** How far ahead of UTC the clock is where it is latest: no one's today is later than there. */
const LATEST_OFFSET = 14 * 3_600_000;

/** The day `raw` is for a task to have been finished on; none that is still to come everywhere. */
const finishedOnOf = (raw: string | undefined): Result<Day | undefined, InvalidTaskArguments> => {
  const day = dayOf("finished_on", raw);
  const latest = new Date(Date.now() + LATEST_OFFSET).toISOString().slice(0, 10);
  return day._tag === "Ok" && day.value !== undefined && day.value > latest
    ? err(new InvalidTaskArguments("`finished_on` is today or a day before, not one to come."))
    : day;
};

const updateOf = ({
  title,
  description,
  version,
  day,
  status,
  finished_on: rawFinishedOn,
  parent,
  folder,
  open_tasks_below: below,
  today,
}: UpdateArguments): Result<TaskUpdate, InvalidTaskArguments> =>
  gen(function* () {
    const edits = [title, description, day, status, rawFinishedOn, parent, folder];
    if (edits.every((given) => given === undefined)) {
      return yield* fail(
        new InvalidTaskArguments(
          "Give what to change: `title`, `description`, `day`, `status`, `finished_on`, `parent` or `folder`.",
        ),
      );
    }
    if (description !== undefined && folder !== undefined) {
      return yield* fail(
        new InvalidTaskArguments(
          "`description` does not go with `folder`: linking moves the description the task has to " +
            "the main note. Change one of them, then the other.",
        ),
      );
    }
    if (below !== undefined && (status === undefined || status === "open")) {
      return yield* fail(
        new InvalidTaskArguments(
          "`open_tasks_below` goes with a `status` of `done` or `cancelled`, and only then.",
        ),
      );
    }
    if (below === "mark_done" && status === "cancelled") {
      return yield* fail(
        new InvalidTaskArguments(
          "The tasks below a cancelled one are cancelled with it or left open: `open_tasks_below` is `cancel` or `leave_open`.",
        ),
      );
    }
    if (rawFinishedOn !== undefined && status === "open") {
      return yield* fail(
        new InvalidTaskArguments(
          "An open task was not finished: `finished_on` goes with a `status` of `done` or `cancelled`, or alone for a task that is one of them already.",
        ),
      );
    }
    const finishedOn = yield* finishedOnOf(rawFinishedOn);
    const newDay = day === null ? null : yield* dayOf("day", day);
    const newFolder = typeof folder === "string" ? yield* folderOf(folder) : folder;
    const edit: TaskEdit = {
      ...(title === undefined ? {} : { title: yield* titleOf(title) }),
      ...(description === undefined ? {} : { description }),
      ...(newDay === undefined ? {} : { day: newDay }),
      ...(status === undefined ? {} : { status }),
      ...(finishedOn === undefined ? {} : { finishedOn }),
      ...(parent === undefined ? {} : { parent }),
      ...(newFolder === undefined ? {} : { folder: newFolder }),
    };
    return { edit, version, openBelow: below, today: yield* dayOf("today", today) };
  });

export const registerTaskTools = (server: McpServer, grant: McpGrant): void => {
  server.registerTool(
    "list_tasks",
    {
      description:
        "Lists the user's tasks in a vault: the open ones, unless `status` says otherwise. A " +
        "subtask is listed as any other task, on a day or on none, with the task it is right " +
        "under as `parent`. Pass a task's ID as `parent` for its subtasks: that gives the done " +
        "and cancelled ones too, unless `status` says otherwise, and only those right under it: " +
        "ask again with the ID of each for those further down. " +
        "Open tasks come by day, those on no day after them, the newest first; done and " +
        "cancelled ones last, the last finished first. For what is due today with what is " +
        "overdue, pass today as `day_to`; for what was finished today, the start of the " +
        "user's day and of the next as `finished_from` and `finished_before`. A finished task " +
        "has `finishedAt`, when its status changed, and `finishedOn`, the day it was finished on, " +
        `only when that was given: then it is the one that counts. Without either of ` +
        `those two times, the order of finished tasks goes by their day in UTC. ${DAYS} ` +
        `${TAGS} \`tags\` are those of each, without the \`#\`; pass one as \`tag\` for the tasks that have it. ` +
        `${DESCRIPTIONS} ${MAIN_NOTES} \`mainNote\` is null when the folder has none, or is gone. \`version\` is what update_task needs to change it. ` +
        `\`total\` is how many tasks fit; when \`truncated\` is true these are not all of them: ${NARROW}`,
      inputSchema: z.object({
        vault: VAULT_ID,
        status: z
          .array(STATUS)
          .min(1)
          .optional()
          .describe(
            "The statuses to list. When left out: `open`; with a time they were finished, `done` and `cancelled`; with `parent`, all three.",
          ),
        parent: z
          .string()
          .optional()
          .describe("Only the subtasks right under the task with this ID, on a day or on none."),
        tag: z
          .string()
          .optional()
          .describe(
            "Only tasks with this tag in their title, with its `#` or without, whatever the case: `2026-12`. One tag.",
          ),
        day_from: z
          .string()
          .optional()
          .describe("Only tasks on this day or later, `YYYY-MM-DD`; none that are on no day."),
        day_to: z
          .string()
          .optional()
          .describe("Only tasks on this day or earlier, `YYYY-MM-DD`; none that are on no day."),
        undated: z
          .boolean()
          .optional()
          .describe("Only tasks on no day. Not together with `day_from` or `day_to`."),
        finished_from: z
          .string()
          .optional()
          .describe(
            "Only tasks done or cancelled at this time or later, in ISO 8601 with the user's time zone, e.g. `2026-12-24T00:00:00+08:00`. One with a `finishedOn` counts as finished all that day, in this time zone.",
          ),
        finished_before: z
          .string()
          .optional()
          .describe("Only tasks done or cancelled before this time, written the same way."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(LIMIT.most)
          .optional()
          .describe(`At most this many tasks: ${LIMIT.usual} when left out, up to ${LIMIT.most}.`),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ vault: id, limit = LIMIT.usual, ...given }) => {
      const query = queryOf(given);
      if (query._tag === "Err") return invalid(query.error.message);
      const opened = await openVault(grant, id, "read");
      if ("refusal" in opened) return opened.refusal;
      const file = await readTasks(grant, opened.vault);
      if (file._tag === "Err") return problem(file.error);
      const parent = parentThere(file.value, given.parent ?? null);
      if (parent._tag === "Err") return problem(parent.error);
      const found = findTasks(file.value, query.value);
      const summaryOf = summariesIn(file.value, await opened.vault.mainNotes());
      const tasks = found.slice(0, limit).map(summaryOf);
      const truncated = found.length > tasks.length;
      const answer = success({ tasks, total: found.length, truncated });
      if (!truncated) return answer;
      const text = `These are the first ${tasks.length} of the ${found.length} tasks. To see the others, ${NARROW}`;
      return { ...answer, content: [...answer.content, { type: "text", text }] };
    },
  );

  server.registerTool(
    "add_task",
    {
      description:
        "Adds one open task to the user's tasks, on a day or on none, or a subtask of the task " +
        "whose ID is `parent`; a subtask has a day of its own, and any number of levels is fine. Gives the task as it is " +
        `now: tell the user the day it is on. ${DAYS} ${TAGS} With \`idempotency_key\`, sending the ` +
        "same again answers as the first time without adding another. For a task done before, add " +
        "it, then give the day it was done as `finished_on` to update_task.",
      inputSchema: z.object({
        vault: VAULT_ID,
        title: z.string().describe("What is to be done, on one line, its tags in it."),
        description: z
          .string()
          .optional()
          .describe("More about it, in Markdown: notes, a list, `[[links]]` to notes."),
        day: z
          .string()
          .optional()
          .describe("The day to do it, `YYYY-MM-DD`. On no day when left out."),
        parent: z
          .string()
          .optional()
          .describe("The ID of the task to add it under. Under none when left out."),
        idempotency_key: z
          .string()
          .optional()
          .describe("A key unique to this task, so that sending it again is safe."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (given) => {
      const { vault: id, title: rawTitle, description = "", day: rawDay } = given;
      const { parent = null, idempotency_key: key } = given;
      const title = titleOf(rawTitle);
      if (title._tag === "Err") return invalid(title.error.message);
      const day = dayOf("day", rawDay);
      if (day._tag === "Err") return invalid(day.error.message);
      if (key !== undefined && !isIdempotencyKey(key)) {
        return invalid(`\`idempotency_key\` is ${IDEMPOTENCY_KEY_RULE}.`);
      }
      const task = { title: title.value, description, day: day.value ?? null, parent };
      return changing(grant, id, (vault, author) => vault.addTask(task, author, key));
    },
  );

  server.registerTool(
    "update_task",
    {
      description:
        "Changes a task's title, description, day, status, `finished_on`, `parent` or `folder`, whichever are " +
        "given, all or none of them: `done` when " +
        "it is done, `cancelled` when it will not be, `open` to take either back. Done or " +
        "cancelled while tasks below it, on any level, are open, it needs `open_tasks_below`: " +
        "ask the user what becomes of them, unless they said. It is finished today unless " +
        "`finished_on` says otherwise: always give that when you bring in tasks that were done " +
        "before, or the user says what day it was done. With `parent` it moves, all below " +
        "it too, under another task that is open. With `folder` it is linked to a folder of its " +
        "own, for a task with notes and files to keep: its description moves to the end of the " +
        "main note there, or into a new one when there is none (`mainNoteCreated`). For a new " +
        "folder, the user's place for them is `taskFolders.folder` in `.kushi/settings.json`, if " +
        "it is set (read_file), `/` for the vault's top level; name it after the task. Only the " +
        "description needs the task's `version`; all the rest keeps what the user changes at " +
        `the same time without it. ${TAGS} ${DESCRIPTIONS} ${MAIN_NOTES} ` +
        "Gives the task as it is now: tell the " +
        `user the day it is on. ${DAYS} Tasks are not deleted here: cancel one added by ` +
        "mistake, or have the user delete it in Kushi.",
      inputSchema: z.object({
        vault: VAULT_ID,
        id: z.string().describe("The task's ID, from list_tasks or add_task."),
        title: z
          .string()
          .optional()
          .describe("The new title, on one line, with the tags it is to have."),
        description: z
          .string()
          .optional()
          .describe(
            "The whole new description, in place of the one it has; empty for none. Goes with `version`. Refused for a task with a `folder`: change its main note.",
          ),
        version: z
          .string()
          .optional()
          .describe(
            "The task's `version` when you read its description. Refused when the description was changed since.",
          ),
        day: z
          .string()
          .nullable()
          .optional()
          .describe("The new day, `YYYY-MM-DD`; `null` for no day."),
        status: STATUS.optional().describe("The new status."),
        finished_on: z
          .string()
          .optional()
          .describe(
            "The day it was done or cancelled, `YYYY-MM-DD` on the user's local date, today or before; also for the tasks below finished with it. With a `status` of `done` or `cancelled`, or alone for a task that is one of them. Another status later takes it away.",
          ),
        open_tasks_below: z
          .enum(OPEN_BELOW)
          .optional()
          .describe(
            "What becomes of the open tasks on every level below this one, as it is done or cancelled: `mark_done`, all are done too (not when this one is cancelled); `cancel`, all are cancelled; `leave_open`, only this one changes. Those done or cancelled already stay as they are.",
          ),
        parent: z
          .string()
          .nullable()
          .optional()
          .describe(
            "The ID of the task to put it under; `null` for none. Not itself, one below it, nor one done or cancelled.",
          ),
        folder: z
          .string()
          .nullable()
          .optional()
          .describe(
            'The path of the folder to link it to, e.g. "projects/garden": one there is, or one to make, with those above it. Not one of another task. `null` unlinks it: the folder and its files stay, and so does what is in the main note.',
          ),
        today: z
          .string()
          .optional()
          .describe(
            "Today on the user's local date, `YYYY-MM-DD`. Only for `folder`, when the user's template for a new main note has the day in it: refused with `today_needed` without it.",
          ),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ vault: id, id: taskId, ...given }) => {
      const update = updateOf(given);
      if (update._tag === "Err") return invalid(update.error.message);
      return changing(grant, id, (vault, author) => vault.updateTask(taskId, update.value, author));
    },
  );
};
