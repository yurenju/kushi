// The MCP tools for tasks (任務): an agent finds them without knowing how the
// tasks file keeps them.
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  type Day,
  emptyTasksFile,
  findTasks,
  isDay,
  parseTasksFile,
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
  gen,
  ok,
  panic,
  type Result,
} from "@kushi/core/lib/result/index.ts";
import { decodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { problemOf, summaryOf, type TasksFileProblem } from "../vault/tasks.ts";
import { failure, type McpGrant, openVault, success, type VaultStub } from "./grant.ts";
import { VAULT_ID } from "./notes.ts";

/** How many tasks `list_tasks` gives when not told, and at most. */
const LIMIT = { usual: 100, most: 500 };

const STATUS = z.enum(["open", "done", "cancelled"]);

/** Said by every tool that takes a day: the server cannot tell the user's day from its own. */
const DAYS =
  "Days are `YYYY-MM-DD` on the user's local date. If you run where the clock is in another " +
  "time zone (UTC, say) and do not know the user's, ask before you work out today.";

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
  return isMoment(raw)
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

/** Why a tasks file cannot be used, as a tool's answer. */
const problem = ({ error }: TasksFileProblem): CallToolResult => {
  const messages: Record<TasksFileProblem["error"], string> = {
    unreadable_tasks_file:
      `The vault's tasks file, "${taskStorePath}", cannot be read as tasks. Nothing was changed. ` +
      "Tell the user: an older version of it may be put back from its history.",
    newer_tasks_file:
      `The vault's tasks file, "${taskStorePath}", was written by a newer Kushi than this server. ` +
      "Nothing was changed. Tell the user to update the server.",
  };
  return failure({ error }, messages[error]);
};

/** The text of the tasks file, from R2 when it is too large for the vault; undefined when there is none. */
const tasksText = async (
  grant: McpGrant,
  vault: VaultStub,
): AsyncResult<string | undefined, TasksFileProblem> => {
  const read = await vault.read(taskStorePath);
  if (read._tag === "Err") return ok(undefined);
  const { hash, text } = read.value;
  if (text !== null) return ok(text);
  const object = await grant.env.ATTACHMENTS.get(hash);
  if (object === null) return panic(`The tasks file's content ${hash} is missing from R2.`);
  const decoded = decodeUtf8(new Uint8Array(await object.arrayBuffer()));
  return decoded._tag === "Ok" ? decoded : err({ error: "unreadable_tasks_file" });
};

/** The tasks to look at: also what this Kushi can make of a newer one's. */
const readTasks = async (
  grant: McpGrant,
  vault: VaultStub,
): AsyncResult<TasksFile, TasksFileProblem> => {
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
        "`total` is how many tasks fit; when `truncated` is true these are not all of them: " +
        "ask for fewer days or a shorter time.",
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
      const text = `These are the first ${tasks.length} of the ${found.length} tasks. Ask for fewer days or a shorter time to see the others.`;
      return { ...answer, content: [...answer.content, { type: "text", text }] };
    },
  );
};
