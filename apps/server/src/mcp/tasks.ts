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
  parseTasksFile,
  type TaskEdit,
  type TaskQuery,
  type TasksFile,
  taskStorePath,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import { isMoment } from "@kushi/core/lib/moment/index.ts";
import {
  type AsyncResult,
  err,
  fail,
  fromPromise,
  gen,
  ok,
  type Result,
} from "@kushi/core/lib/result/index.ts";
import { actorOf } from "../access/access.ts";
import { IDEMPOTENCY_KEY_RULE, isIdempotencyKey } from "../api/append.ts";
import { grantsOf } from "../oauth/grants.ts";
import {
  problemOf,
  summaryOf,
  type TaskAuthor,
  type TaskOutcome,
  type TaskProblem,
  tasksTextInR2,
} from "../vault/tasks.ts";
import { failure, type McpGrant, openVault, success, type VaultStub } from "./grant.ts";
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

/** The moment `raw` is, when the argument `name` was given. */
const momentOf = (
  name: string,
  raw: string | undefined,
): Result<Date | undefined, InvalidTaskArguments> => {
  if (raw === undefined) return ok(undefined);
  // Date.parse takes 02-30 for 03-02.
  return isMoment(raw) && isDay(raw.slice(0, 10))
    ? ok(new Date(raw))
    : err(
        new InvalidTaskArguments(
          `\`${name}\` is a time with its time zone, as \`2026-12-24T00:00:00+08:00\`.`,
        ),
      );
};

type ListArguments = {
  readonly status?: readonly TaskStatus[] | undefined;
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
    const usual: readonly TaskStatus[] = ofFinished ? ["done", "cancelled"] : ["open"];
    return {
      status: given.status ?? usual,
      dayFrom,
      dayTo,
      undated,
      finishedFrom,
      finishedBefore,
    };
  });

/** Why a tool did not do what was asked of the tasks, as its answer. */
const problem = (why: TaskProblem): CallToolResult => {
  const messages: Record<TaskProblem["error"], string> = {
    unreadable_tasks_file:
      `The vault's tasks file, "${taskStorePath}", cannot be read as tasks, and was left as it is. ` +
      "Tell the user: an older version of it may be put back from its history.",
    newer_tasks_file:
      `The vault's tasks file, "${taskStorePath}", was written by a newer Kushi than this server, ` +
      "which cannot change it. Tell the user to update the server.",
    version_conflict:
      "The task's description was changed since you read it, and nothing was changed now. " +
      "`description` is what it is, at `version`: work your change into that, and send it again.",
    not_found: "There is no task with that `id`, or it was deleted. Find it with list_tasks.",
    already_exists: `Something else is where the vault's tasks file goes, "${taskStorePath}".`,
    too_large:
      `With this the vault's tasks file, "${taskStorePath}", would be larger than it may be, or it ` +
      "already is; nothing was changed. Shorten a long title or description, or else tell the user.",
  };
  return failure(why, messages[why.error]);
};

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

/** The name the user granted the client under. */
export const grantedName = async ({ env, origin, credential }: McpGrant): Promise<string> => {
  if (credential.clientName !== undefined) return credential.clientName;
  // A grant from before it kept the name: the list of grants has it.
  const grants = await fromPromise(
    () => grantsOf(origin, env, credential.accountId),
    () => undefined,
  );
  const listed = grants._tag === "Ok" ? grants.value : [];
  const grant = listed.find(({ id }) => id === credential.grantId);
  // Not to know the name is no reason to refuse; the change is still told from the app's.
  return grant?.clientName ?? credential.auth.clientId ?? "MCP";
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
};

const editOf = ({
  title,
  description,
  version,
  day,
  status,
}: UpdateArguments): Result<TaskEdit, InvalidTaskArguments> =>
  gen(function* () {
    if ([title, description, day, status].every((given) => given === undefined)) {
      return yield* fail(
        new InvalidTaskArguments("Give what to change: `title`, `description`, `day` or `status`."),
      );
    }
    if (description !== undefined && version === undefined) {
      return yield* fail(
        new InvalidTaskArguments(
          "To change the `description`, give the task's `version` from list_tasks too, so that " +
            "nothing the user wrote since you read it is lost.",
        ),
      );
    }
    const newDay = day === null ? null : yield* dayOf("day", day);
    return {
      ...(title === undefined ? {} : { title: yield* titleOf(title) }),
      ...(description === undefined ? {} : { description }),
      ...(newDay === undefined ? {} : { day: newDay }),
      ...(status === undefined ? {} : { status }),
    };
  });

export const registerTaskTools = (server: McpServer, grant: McpGrant): void => {
  server.registerTool(
    "list_tasks",
    {
      description:
        "Lists the user's tasks in a vault: the open ones, unless `status` says otherwise. " +
        "Open tasks come by day, those on no day after them, the newest first; done and " +
        "cancelled ones last, the last finished first. For what is due today with what is " +
        "overdue, pass today as `day_to`; for what was finished today, the start of the " +
        `user's day and of the next as \`finished_from\` and \`finished_before\`. ${DAYS} ` +
        `${DESCRIPTIONS} \`version\` is what update_task needs to change it. ` +
        `\`total\` is how many tasks fit; when \`truncated\` is true these are not all of them: ${NARROW}`,
      inputSchema: z.object({
        vault: VAULT_ID,
        status: z
          .array(STATUS)
          .min(1)
          .optional()
          .describe(
            "The statuses to list. When left out: `open`, or `done` and `cancelled` with a time they were finished.",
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
            "Only tasks done or cancelled at this time or later, in ISO 8601 with its time zone, e.g. `2026-12-24T00:00:00+08:00`.",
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
      const found = findTasks(file.value, query.value);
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
        "Adds one open task to the user's tasks, on a day or on none. Gives the task as it is " +
        `now: tell the user the day it is on. ${DAYS} With \`idempotency_key\`, sending the ` +
        "same again answers as the first time without adding another.",
      inputSchema: z.object({
        vault: VAULT_ID,
        title: z.string().describe("What is to be done, on one line."),
        description: z
          .string()
          .optional()
          .describe("More about it, in Markdown: notes, a list, `[[links]]` to notes."),
        day: z
          .string()
          .optional()
          .describe("The day to do it, `YYYY-MM-DD`. On no day when left out."),
        idempotency_key: z
          .string()
          .optional()
          .describe("A key unique to this task, so that sending it again is safe."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ vault: id, title: rawTitle, description = "", day: rawDay, idempotency_key: key }) => {
      const title = titleOf(rawTitle);
      if (title._tag === "Err") return invalid(title.error.message);
      const day = dayOf("day", rawDay);
      if (day._tag === "Err") return invalid(day.error.message);
      if (key !== undefined && !isIdempotencyKey(key)) {
        return invalid(`\`idempotency_key\` is ${IDEMPOTENCY_KEY_RULE}.`);
      }
      const task = { title: title.value, description, day: day.value ?? null };
      return changing(grant, id, (vault, author) => vault.addTask(task, author, key));
    },
  );

  server.registerTool(
    "update_task",
    {
      description:
        "Changes a task's title, description, day or status, whichever are given: `done` when " +
        "it is done, `cancelled` when it will not be, `open` to take either back. Only the " +
        "description needs the task's `version`; all the rest keeps what the user changes at " +
        `the same time without it. ${DESCRIPTIONS} ` +
        "Gives the task as it is now: tell the " +
        `user the day it is on. ${DAYS} Tasks are not deleted here: cancel one added by ` +
        "mistake, or have the user delete it in Kushi.",
      inputSchema: z.object({
        vault: VAULT_ID,
        id: z.string().describe("The task's ID, from list_tasks or add_task."),
        title: z.string().optional().describe("The new title, on one line."),
        description: z
          .string()
          .optional()
          .describe(
            "The whole new description, in place of the one it has; empty for none. Goes with `version`.",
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
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ vault: id, id: taskId, ...given }) => {
      const edit = editOf(given);
      if (edit._tag === "Err") return invalid(edit.error.message);
      return changing(grant, id, (vault, author) =>
        vault.updateTask(taskId, edit.value, author, given.version),
      );
    },
  );
};
