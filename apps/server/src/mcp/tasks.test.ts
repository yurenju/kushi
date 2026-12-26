// The MCP tools for tasks (任務) over the Worker's /mcp, with the MCP SDK's
// client, as in mcp.test.ts; what they did is read from the tasks file.
import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { mergerFor } from "@kushi/core/core/merging/index.ts";
import {
  addTask,
  changeTask,
  emptyTasksFile,
  parseTasksFile,
  type TaskEdit,
  type TasksFile,
  writeTasksFile,
} from "@kushi/core/core/tasks/index.ts";
import { parseNotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { sha256Hex } from "@kushi/core/lib/sha256/index.ts";
import { apiPaths } from "@kushi/core/sync/http-server-vault.ts";
import { call as send } from "../access/testing.ts";
import { grantOf } from "../oauth/grants.ts";
import {
  authorize,
  type Browser,
  createVault,
  grantDirectly,
  routeFetchToWorker,
  signedInOwner,
} from "../oauth/testing.ts";
import {
  FOUND_TASKS,
  HISTORY,
  LISTING,
  mcpClient,
  NOTE,
  parsed,
  registerMcpClient,
  TASK,
  TRASH,
} from "./testing.ts";

const TASKS_FILE = ".kushi/tasks.json";
/** `TEST_SIZE_LIMITS.note` (vitest.config.ts): a larger tasks file is kept in R2. */
const NOTE_LIMIT = 16_384;

let owner: Browser;
/** A token that may do anything, to set vaults up as the app would, through the API. */
let ownerToken = "";

beforeAll(async () => {
  routeFetchToWorker();
  owner = await signedInOwner();
  ownerToken = (await authorize(owner, { access: "write", vaults: "all" })).access_token;
});

beforeEach(() => {
  routeFetchToWorker();
});

/** A new vault, with `text` as its tasks file when given, and an agent granted `access` to it. */
const agentWith = async (
  text?: string,
  access: "read" | "write" = "write",
): Promise<{ vault: string; mcp: Client }> => {
  const vault = await createVault(ownerToken, crypto.randomUUID());
  if (text !== undefined) await putTasks(vault, text);
  const { access_token } = await authorize(
    owner,
    { access, vaults: [vault] },
    await registerMcpClient("Claude"),
  );
  return { vault, mcp: await mcpClient(access_token) };
};

const putTasks = async (vault: string, text: string): Promise<void> => {
  const created = await send(ownerToken, "PUT", apiPaths.file(vault, TASKS_FILE), text, {
    "If-None-Match": "*",
  });
  expect(created.status).toBe(201);
};

/** A task by its title, which is its ID too, the day it is on, and what was done to it later. */
type Made = readonly [
  title: string,
  day: string | null,
  edits?: readonly (readonly [at: string, edit: TaskEdit])[],
];

/** The text of a tasks file with these tasks, made in the app a minute apart on 2026-12-01. */
const tasksText = (tasks: readonly Made[]): string =>
  writeTasksFile(
    tasks.reduce((file, [title, day, edits = []], index) => {
      const at = new Date(Date.UTC(2026, 11, 1, 0, index));
      const added = addTask(file, { id: title, title, day }, { at, changeId: `${title}-0` });
      return edits.reduce(
        (last, [time, edit], nth) =>
          changeTask(last, title, edit, { at: new Date(time), changeId: `${title}-${nth + 1}` }),
        added,
      );
    }, emptyTasksFile),
  );

/** Tasks enough to make a file larger than `NOTE_LIMIT`. */
const many = Array.from({ length: 90 }, (_, index): Made => [`很多 ${index}`, "2026-12-31"]);

const call = (mcp: Client, name: string, args: Record<string, unknown>) =>
  mcp.callTool({ name, arguments: args });

/** What `list_tasks` answers to `query`. */
const list = async (mcp: Client, vault: string, query: Record<string, unknown> = {}) =>
  parsed(await call(mcp, "list_tasks", { vault, ...query }), FOUND_TASKS);

const titles = async (mcp: Client, vault: string, query: Record<string, unknown> = {}) =>
  (await list(mcp, vault, query)).tasks.map(({ title }) => title);

/** What the tools say of an open task as `tasksText` makes it, but its day. */
const plain = (title: string) => ({
  id: title,
  title,
  tags: [],
  description: "",
  version: `${title}-0`,
  status: "open",
  parent: null,
  folder: null,
  mainNote: null,
});

describe("listing tasks", () => {
  test("gives the open ones, in the order of the task page, with nothing of their changes", async () => {
    const { vault, mcp } = await agentWith(
      tasksText([
        ["沒日期舊", null],
        ["下週", "2026-12-28"],
        ["完成的", "2026-12-24", [["2026-12-24T01:00:00Z", { status: "done" }]]],
        ["過期", "2026-12-21"],
        ["刪掉的", "2026-12-24", [["2026-12-24T01:00:00Z", { deleted: true }]]],
        ["沒日期新", null],
      ]),
      "read",
    );

    const found = await call(mcp, "list_tasks", { vault });

    expect(found.structuredContent).toEqual({
      tasks: [
        { ...plain("過期"), day: "2026-12-21" },
        { ...plain("下週"), day: "2026-12-28" },
        { ...plain("沒日期新"), day: null },
        { ...plain("沒日期舊"), day: null },
      ],
      total: 4,
      truncated: false,
    });
    const all = await titles(mcp, vault, { status: ["open", "done", "cancelled"] });
    expect(all).toEqual(["過期", "下週", "沒日期新", "沒日期舊", "完成的"]);
  });

  test("finds those of a range of days, the overdue ones first, or those on no day", async () => {
    const { vault, mcp } = await agentWith(
      tasksText([
        ["沒日期", null],
        ["今天", "2026-12-24"],
        ["明天", "2026-12-25"],
        ["過期", "2026-12-21"],
        ["下週", "2026-12-28"],
      ]),
    );

    expect(await titles(mcp, vault, { day_to: "2026-12-24" })).toEqual(["過期", "今天"]);
    expect(await titles(mcp, vault, { day_from: "2026-12-25" })).toEqual(["明天", "下週"]);
    expect(await titles(mcp, vault, { day_from: "2026-12-24", day_to: "2026-12-25" })).toEqual([
      "今天",
      "明天",
    ]);
    expect(await titles(mcp, vault, { undated: true })).toEqual(["沒日期"]);
  });

  test("finds what was finished in a stretch of time, wherever its day begins", async () => {
    // 2026-12-24 in Taipei is from 16:00 UTC the day before.
    const { vault, mcp } = await agentWith(
      tasksText([
        ["前一天", null, [["2026-12-23T15:59:59Z", { status: "done" }]]],
        ["一早完成", null, [["2026-12-23T16:00:00Z", { status: "done" }]]],
        ["中午取消", "2026-12-20", [["2026-12-24T04:00:00Z", { status: "cancelled" }]]],
        ["隔天", null, [["2026-12-24T16:00:00Z", { status: "done" }]]],
        ["還沒", "2026-12-24"],
      ]),
    );
    const today = {
      finished_from: "2026-12-24T00:00:00+08:00",
      finished_before: "2026-12-25T00:00:00+08:00",
    };

    expect((await list(mcp, vault, today)).tasks).toEqual([
      {
        ...plain("中午取消"),
        status: "cancelled",
        day: "2026-12-20",
        finishedAt: "2026-12-24T04:00:00.000Z",
      },
      {
        ...plain("一早完成"),
        status: "done",
        day: null,
        finishedAt: "2026-12-23T16:00:00.000Z",
      },
    ]);
    expect(await titles(mcp, vault, { ...today, status: ["done"] })).toEqual(["一早完成"]);
  });

  test("finds what was given the day it was finished on by that whole day, where the query is", async () => {
    // Both on the 24th, said to be done before.
    const at = "2026-12-24T04:00:00Z";
    const { vault, mcp } = await agentWith(
      tasksText([
        ["前天做的", null, [[at, { status: "done", finishedOn: "2026-12-22" }]]],
        ["昨天做的", null, [[at, { status: "done", finishedOn: "2026-12-23" }]]],
        ["今天做的", null, [["2026-12-24T01:00:00Z", { status: "done" }]]],
      ]),
    );
    const between = (from: string, before: string) =>
      titles(mcp, vault, { finished_from: from, finished_before: before });

    expect(await between("2026-12-24T00:00:00+08:00", "2026-12-25T00:00:00+08:00")).toEqual([
      "今天做的",
    ]);
    expect(await between("2026-12-23T00:00:00+08:00", "2026-12-24T00:00:00+08:00")).toEqual([
      "昨天做的",
    ]);
    expect(await between("2026-12-23T00:00:00-05:00", "2026-12-24T00:00:00-05:00")).toEqual([
      // 20:00 on the 23rd there, before the other was said to be done.
      "昨天做的",
      "今天做的",
    ]);
    // Any part of the day will do.
    expect(await between("2026-12-22T18:00:00+08:00", "2026-12-23T06:00:00+08:00")).toEqual([
      "昨天做的",
      "前天做的",
    ]);
    expect(await titles(mcp, vault, { status: ["done"] })).toEqual([
      "今天做的",
      "昨天做的",
      "前天做的",
    ]);
  });

  test("finds those with a tag in their title, and tells the tags of each", async () => {
    const { vault, mcp } = await agentWith(
      tasksText([
        ["修腳踏車煞車 #2026-12", "2026-12-24"],
        ["讀 #593 #Book #2026-12", null],
        ["還書 #book", null],
        ["買年曆 #2026-12", null, [["2026-12-24T01:00:00Z", { status: "done" }]]],
      ]),
      "read",
    );

    const month = await list(mcp, vault, { tag: "#2026-12", limit: 1 });
    expect(month).toMatchObject({ total: 2, truncated: true });
    expect(month.tasks).toEqual([
      { ...plain("修腳踏車煞車 #2026-12"), tags: ["2026-12"], day: "2026-12-24" },
    ]);
    const { tasks } = await list(mcp, vault, { tag: "2026-12", undated: true });
    expect(tasks.map(({ tags }) => tags)).toEqual([["Book", "2026-12"]]);
    expect(await titles(mcp, vault, { tag: "BOOK" })).toEqual([
      "還書 #book",
      "讀 #593 #Book #2026-12",
    ]);
    expect(await titles(mcp, vault, { tag: "2026-12", status: ["done"] })).toEqual([
      "買年曆 #2026-12",
    ]);
    expect(await titles(mcp, vault, { tag: "沒有" })).toEqual([]);
  });

  test("a tag is added by changing the title", async () => {
    const { vault, mcp } = await agentWith(tasksText([["還書", null]]));
    const given = { vault, id: "還書", title: "還書 #重要" };
    const changed = await call(mcp, "update_task", given);
    expect(changed.structuredContent).toMatchObject({ title: "還書 #重要", tags: ["重要"] });
    expect(await titles(mcp, vault, { tag: "重要" })).toEqual(["還書 #重要"]);
  });

  test("gives up to `limit`, and says how many there are and that these are not all", async () => {
    const { vault, mcp } = await agentWith(
      tasksText(Array.from({ length: 101 }, (_, index) => [`任務 ${index}`, "2026-12-24"])),
    );

    const usual = await call(mcp, "list_tasks", { vault });
    const two = await list(mcp, vault, { limit: 2 });
    const all = await call(mcp, "list_tasks", { vault, limit: 500 });

    expect(parsed(usual, FOUND_TASKS)).toMatchObject({ total: 101, truncated: true });
    expect(parsed(usual, FOUND_TASKS).tasks).toHaveLength(100);
    expect(JSON.stringify(usual.content)).toContain("100 of the 101");
    expect(JSON.stringify(usual.content)).toContain("`limit`");
    expect(two.tasks.map(({ title }) => title)).toEqual(["任務 0", "任務 1"]);
    expect(two).toMatchObject({ total: 101, truncated: true });
    expect(parsed(all, FOUND_TASKS)).toMatchObject({ total: 101, truncated: false });
    expect(all.content).toHaveLength(1);
    expect((await call(mcp, "list_tasks", { vault, limit: 501 })).isError).toBe(true);
  });

  test.each([
    ["a day that is not in the calendar", { day_from: "2026-02-30" }],
    ["a tag that is only digits", { tag: "#593" }],
    ["a blank tag", { tag: " " }],
    ["two tags", { tag: "#重要 #2026-12" }],
    ["a day said in words", { day_to: "today" }],
    ["no day together with a range of days", { undated: true, day_to: "2026-12-24" }],
    ["a time without its time zone", { finished_from: "2026-12-24T00:00:00" }],
    ["a time on a day not in the calendar", { finished_from: "2026-02-30T00:00:00+08:00" }],
    ["a time that is only a day", { finished_before: "2026-12-24" }],
    ["when open tasks were finished", { finished_from: "2026-12-24T00:00:00Z", status: ["open"] }],
  ])("refuses %s", async (_, query) => {
    const { vault, mcp } = await agentWith(tasksText([["今天", "2026-12-24"]]));

    const refused = await call(mcp, "list_tasks", { vault, ...query });

    expect(refused.isError).toBe(true);
    expect(refused.structuredContent).toEqual({ error: "invalid_request" });
  });

  test("a vault with no tasks file has none, and still no file", async () => {
    const { vault, mcp } = await agentWith();

    expect(await list(mcp, vault)).toEqual({ tasks: [], total: 0, truncated: false });

    const listed = await call(mcp, "list_notes", { vault, recursive: true });
    expect(parsed(listed, LISTING).entries).toEqual([]);
  });

  test("says when the file cannot be read as tasks", async () => {
    const { vault, mcp } = await agentWith('{"version": 1, "tasks": [{"title": "訂旅館"}]}');

    const refused = await call(mcp, "list_tasks", { vault });

    expect(refused.isError).toBe(true);
    expect(refused.structuredContent).toEqual({ error: "unreadable_tasks_file" });
    expect(JSON.stringify(refused.content)).toContain(TASKS_FILE);
  });

  test("gives what it can read of a file from a newer Kushi, and says when that is nothing", async () => {
    const newer = tasksText([["今天", "2026-12-24"]]).replace('"version": 1', '"version": 2');
    const readable = await agentWith(newer);
    const other = await agentWith('{"version": 2, "tasks": {}}');

    expect(await titles(readable.mcp, readable.vault)).toEqual(["今天"]);
    const refused = await call(other.mcp, "list_tasks", { vault: other.vault });
    expect(refused.structuredContent).toEqual({ error: "newer_tasks_file" });
  });

  test("reads a file too large for the vault's database", async () => {
    const text = tasksText([["今天", "2026-12-24"], ...many]);
    expect(text.length).toBeGreaterThan(NOTE_LIMIT);
    const { vault, mcp } = await agentWith(text);

    expect(await titles(mcp, vault, { day_to: "2026-12-24" })).toEqual(["今天"]);
  });

  test("a vault the grant does not list is not found", async () => {
    const { mcp } = await agentWith();
    const other = await createVault(ownerToken, crypto.randomUUID());

    const refused = await call(mcp, "list_tasks", { vault: other });

    expect(refused.structuredContent).toEqual({ error: "not_found" });
  });

  test("asks for days on the user's calendar, not the server's", async () => {
    const { mcp } = await agentWith();
    const { tools } = await mcp.listTools();
    expect(tools.find(({ name }) => name === "list_tasks")?.description).toContain(
      "the user's local date",
    );
  });
});

/** A tasks file's text, as the app reads it. */
const read = (text: string): TasksFile => {
  const parsedFile = parseTasksFile(text);
  return parsedFile._tag === "Ok"
    ? parsedFile.value
    : panic("The tasks file does not read.", parsedFile.error);
};

/** The tasks file as it is now, as the app reads it, and its version. */
const tasksFile = async (vault: string) => {
  const answer = await send(ownerToken, "GET", apiPaths.file(vault, TASKS_FILE));
  expect(answer.status).toBe(200);
  const text = new TextDecoder().decode(await answer.arrayBuffer());
  return { text, tasks: read(text).tasks, version: answer.headers.get("Kushi-Version") };
};

/** What `add_task` or `update_task` answers. */
const task = async (mcp: Client, tool: "add_task" | "update_task", args: Record<string, unknown>) =>
  parsed(await call(mcp, tool, args), TASK);

const refusalOf = async (mcp: Client, tool: string, args: Record<string, unknown>) => {
  const answer = await call(mcp, tool, args);
  expect(answer.isError).toBe(true);
  return answer.structuredContent;
};

describe("adding a task", () => {
  test("makes the tasks file with the first one, and gives each as it is now", async () => {
    const { vault, mcp } = await agentWith();

    const dated = await task(mcp, "add_task", { vault, title: " 訂旅館 ", day: "2026-12-28" });
    const undated = await task(mcp, "add_task", { vault, title: "買票" });

    const { tasks, text } = await tasksFile(vault);
    const [version, other] = tasks.map(({ changes }) => changes[0]?.id);
    const none = { parent: null, folder: null, mainNote: null };
    const open = { tags: [], description: "", status: "open", ...none };
    expect(dated).toEqual({ ...open, id: dated.id, title: "訂旅館", day: "2026-12-28", version });
    expect(undated).toEqual({ ...open, id: undated.id, title: "買票", day: null, version: other });
    expect(tasks.map(({ id }) => id)).toEqual([dated.id, undated.id]);
    expect(JSON.parse(text)).toMatchObject({ version: 1 });
    expect((await list(mcp, vault)).tasks).toEqual([dated, undated]);
  });

  test("with a description, kept as given; one of only space is none", async () => {
    const { vault, mcp } = await agentWith();
    const description = "- [ ] 先問朋友\n\n見 [[京都行程]]";

    const added = await task(mcp, "add_task", { vault, title: "訂旅館", description });
    const blank = await task(mcp, "add_task", { vault, title: "買票", description: " \n" });

    expect(added.description).toBe(description);
    expect(blank.description).toBe("");
    expect((await list(mcp, vault)).tasks).toEqual([blank, added]);
    const { tasks } = await tasksFile(vault);
    expect(tasks.map(({ changes }) => changes[0]?.set.description)).toEqual([
      description,
      undefined,
    ]);
  });

  test("records the change as the client's, by the name the user granted it under", async () => {
    const { vault, mcp } = await agentWith(tasksText([["在 app 加的", null]]));

    await task(mcp, "add_task", { vault, title: "agent 加的" });
    await task(mcp, "update_task", { vault, id: "在 app 加的", status: "done" });

    const { tasks } = await tasksFile(vault);
    expect(tasks.map(({ changes }) => changes.map(({ by }) => by))).toEqual([
      [undefined, "Claude"],
      ["Claude"],
    ]);
  });

  test("names the client of a grant from before grants kept the name", async () => {
    const { vault } = await agentWith();
    const accountId = grantOf(ownerToken)?.accountId ?? panic("Not a token of the provider.");
    const older = await grantDirectly(
      accountId,
      { access: "write", vaults: [vault] },
      await registerMcpClient(),
      { clientName: "舊的 agent" },
    );

    await task(await mcpClient(older.access_token), "add_task", { vault, title: "買票" });

    expect((await tasksFile(vault)).tasks[0]?.changes[0]?.by).toBe("舊的 agent");
  });

  test("sent again with the same idempotency_key, answers as the first time and adds once", async () => {
    const { vault, mcp } = await agentWith();
    await call(mcp, "append_note", {
      vault,
      path: "log.md",
      text: "- a",
      idempotency_key: "once",
    });
    const add = { vault, title: "訂旅館", idempotency_key: "once" };

    const first = await call(mcp, "add_task", add);
    await task(mcp, "update_task", { vault, id: parsed(first, TASK).id, title: "訂民宿" });
    const again = await call(mcp, "add_task", add);
    const other = await call(mcp, "add_task", { ...add, idempotency_key: "twice" });

    expect(parsed(first, TASK).title).toBe("訂旅館");
    expect(again.structuredContent).toEqual(first.structuredContent);
    expect(parsed(other, TASK).id).not.toBe(parsed(first, TASK).id);
    expect(await titles(mcp, vault)).toEqual(["訂旅館", "訂民宿"]);
  });

  test("with the key another client used adds its own", async () => {
    const { vault, mcp } = await agentWith();
    const { access_token } = await authorize(
      owner,
      { access: "write", vaults: [vault] },
      await registerMcpClient(),
    );
    const add = { vault, title: "訂旅館", idempotency_key: "once" };

    await task(mcp, "add_task", add);
    await task(await mcpClient(access_token), "add_task", add);

    expect(await titles(mcp, vault)).toEqual(["訂旅館", "訂旅館"]);
  });

  test("refuses a blank title, a day not in the calendar and an empty key, and makes no file", async () => {
    const { vault, mcp } = await agentWith();

    for (const args of [
      { title: "  " },
      { title: "訂旅館", day: "2026-02-30" },
      { title: "訂旅館", day: "tomorrow" },
      { title: "訂旅館", idempotency_key: "" },
    ]) {
      expect(await refusalOf(mcp, "add_task", { vault, ...args })).toEqual({
        error: "invalid_request",
      });
    }
    const listed = await call(mcp, "list_notes", { vault, recursive: true });
    expect(parsed(listed, LISTING).entries).toEqual([]);
  });
});

describe("updating a task", () => {
  test("changes the title, the day and the status, as one change a call", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", "2026-12-24"]]));
    const update = (edit: Record<string, unknown>) =>
      task(mcp, "update_task", { vault, id: "訂旅館", ...edit });

    const done = await update({ title: "訂民宿", day: "2026-12-28", status: "done" });
    const undated = await update({ day: null });
    const cancelled = await update({ status: "cancelled" });
    const open = await update({ status: "open" });

    expect(done).toMatchObject({ title: "訂民宿", day: "2026-12-28", status: "done" });
    expect(undated).toEqual({ ...done, day: null });
    expect(cancelled).toMatchObject({ status: "cancelled", day: null });
    expect(open).toEqual({ ...plain("訂旅館"), title: "訂民宿", day: null });
    const { tasks } = await tasksFile(vault);
    const [, ...changes] = tasks[0]?.changes ?? [];
    expect(changes.map(({ set }) => set)).toEqual([
      { title: "訂民宿", day: "2026-12-28", status: "done" },
      { day: null },
      { status: "cancelled" },
      { status: "open" },
    ]);
    expect(changes.at(0)?.at).toBe(done.finishedAt);
  });

  test("to what it is already succeeds, and leaves the file as it was", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", "2026-12-24"]]));
    const before = await tasksFile(vault);

    const same = { title: "訂旅館 ", day: "2026-12-24", status: "open" };
    const answer = await task(mcp, "update_task", { vault, id: "訂旅館", ...same });

    expect(answer).toEqual({ ...plain("訂旅館"), day: "2026-12-24" });
    expect((await tasksFile(vault)).version).toBe(before.version);
  });

  test("refuses nothing to change, a blank title and a day not in the calendar", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", "2026-12-24"]]));
    const before = await tasksFile(vault);

    for (const edit of [{}, { title: " " }, { day: "2026-13-01" }, { status: "done", title: "" }]) {
      expect(await refusalOf(mcp, "update_task", { vault, id: "訂旅館", ...edit })).toEqual({
        error: "invalid_request",
      });
    }
    expect((await tasksFile(vault)).version).toBe(before.version);
  });

  test("a task that is not there, or was deleted, is not found", async () => {
    const { vault, mcp } = await agentWith(
      tasksText([["刪掉的", null, [["2026-12-24T01:00:00Z", { deleted: true }]]]]),
    );
    const none = await agentWith();
    const before = await tasksFile(vault);

    for (const id of ["刪掉的", "沒有的"]) {
      expect(await refusalOf(mcp, "update_task", { vault, id, status: "done" })).toEqual({
        error: "not_found",
      });
    }
    expect(
      await refusalOf(none.mcp, "update_task", { vault: none.vault, id: "x", status: "done" }),
    ).toEqual({ error: "not_found" });
    expect((await tasksFile(vault)).version).toBe(before.version);
  });
});

describe("the day a task was finished on", () => {
  /** The day `hours` from now in UTC. */
  const dayIn = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 10);

  test("is given as it is done, before it was made too, and it is not among today's", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", "2026-10-30"]]));

    const done = await task(mcp, "update_task", {
      vault,
      id: "訂旅館",
      status: "done",
      finished_on: "2026-11-02",
    });

    expect(done).toMatchObject({ status: "done", finishedOn: "2026-11-02" });
    const { tasks } = await tasksFile(vault);
    const change = tasks[0]?.changes.at(-1);
    expect(change?.set).toEqual({ status: "done", finishedOn: "2026-11-02" });
    // The change is still of when it was made.
    expect(done.finishedAt).toBe(change?.at);
    expect(done.finishedAt?.slice(0, 7)).not.toBe("2026-11");
    const today = `${done.finishedAt?.slice(0, 10)}T00:00:00Z`;
    expect(await titles(mcp, vault, { finished_from: today })).toEqual([]);
  });

  test("is changed alone once it is done or cancelled, and gone when it is open again", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", null]]));
    const update = (edit: Record<string, unknown>) =>
      task(mcp, "update_task", { vault, id: "訂旅館", ...edit });

    expect(await update({ status: "cancelled" })).not.toHaveProperty("finishedOn");
    expect(await update({ finished_on: "2026-12-01" })).toMatchObject({
      status: "cancelled",
      finishedOn: "2026-12-01",
    });
    expect(await update({ status: "open" })).not.toHaveProperty("finishedOn");
  });

  test("is refused for an open task, and one made open, with nothing changed", async () => {
    const { vault, mcp } = await agentWith(
      tasksText([
        ["還沒", null],
        ["完成的", null, [["2026-12-24T01:00:00Z", { status: "done" }]]],
      ]),
    );
    const before = await tasksFile(vault);
    const finished_on = "2026-12-01";

    const open = { vault, id: "還沒", title: "改了", finished_on };
    expect(await refusalOf(mcp, "update_task", open)).toEqual({ error: "not_finished" });
    const reopened = { vault, id: "完成的", status: "open", finished_on };
    expect(await refusalOf(mcp, "update_task", reopened)).toEqual({ error: "invalid_request" });
    expect((await tasksFile(vault)).version).toBe(before.version);
  });

  test("may be today wherever it is latest, no later, and is a day in the calendar", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", null]]));
    const done = { vault, id: "訂旅館", status: "done" };

    for (const finished_on of [dayIn(14 + 24), "2026-02-30"]) {
      expect(await refusalOf(mcp, "update_task", { ...done, finished_on })).toEqual({
        error: "invalid_request",
      });
    }
    const finished_on = dayIn(14);
    expect(await task(mcp, "update_task", { ...done, finished_on })).toMatchObject({
      finishedOn: finished_on,
    });
  });

  test.each([
    ["mark_done", "done"],
    ["cancel", "cancelled"],
  ])("is that of those below it that are finished with it: %s", async (below, status) => {
    const { vault, mcp } = await agentWith(
      tasksText([
        ["種菜", null],
        ["買土", null, [["2026-12-02T01:00:00Z", { parent: "種菜" }]]],
        [
          "澆水",
          null,
          [["2026-12-02T01:00:00Z", { parent: "種菜", status: "done", finishedOn: "2026-12-02" }]],
        ],
      ]),
    );

    await task(mcp, "update_task", {
      vault,
      id: "種菜",
      status: "done",
      open_tasks_below: below,
      finished_on: "2026-12-05",
    });

    const { tasks } = await tasksFile(vault);
    expect(tasks.map(({ id, status: now, finishedOn }) => [id, now, finishedOn])).toEqual([
      ["種菜", "done", "2026-12-05"],
      ["買土", status, "2026-12-05"],
      ["澆水", "done", "2026-12-02"],
    ]);
  });

  test("is asked for of agents that bring in tasks done before", async () => {
    const { mcp } = await agentWith();
    const { tools } = await mcp.listTools();
    const says = (tool: string) => tools.find(({ name }) => name === tool)?.description ?? "";
    for (const tool of ["add_task", "update_task"]) expect(says(tool)).toContain("`finished_on`");
  });
});

describe("a task's description", () => {
  const AT = "2026-12-24T01:00:00Z";
  const written = () =>
    agentWith(tasksText([["訂旅館", "2026-12-24", [[AT, { description: "靠車站" }]]]]));
  /** Has the app, on another device, put `text` in place of the tasks file. */
  const replace = async (vault: string, text: string) => {
    const { version } = await tasksFile(vault);
    const put = await send(ownerToken, "PUT", apiPaths.file(vault, TASKS_FILE), text, {
      "If-Match": version ?? "",
    });
    expect(put.status).toBe(200);
  };

  test("is changed, and taken away, at the version it was read at, by the client's name", async () => {
    const { vault, mcp } = await written();
    const [read1] = (await list(mcp, vault)).tasks;
    expect(read1).toMatchObject({ description: "靠車站", version: "訂旅館-1" });

    const changed = await task(mcp, "update_task", {
      vault,
      id: "訂旅館",
      description: "靠車站\n- 含早餐",
      version: read1?.version,
    });
    expect(changed.description).toBe("靠車站\n- 含早餐");
    const cleared = await task(mcp, "update_task", {
      vault,
      id: "訂旅館",
      description: "",
      version: changed.version,
    });

    expect(cleared.description).toBe("");
    const [, , ...changes] = (await tasksFile(vault)).tasks[0]?.changes ?? [];
    expect(changes.map(({ by, set }) => [by, set])).toEqual([
      ["Claude", { description: "靠車站\n- 含早餐" }],
      ["Claude", { description: "" }],
    ]);
  });

  test("is not changed without a version, which says why", async () => {
    const { vault, mcp } = await written();
    const before = await tasksFile(vault);

    const answer = await call(mcp, "update_task", { vault, id: "訂旅館", description: "新的" });

    expect(answer.isError).toBe(true);
    expect(answer.structuredContent).toEqual({ error: "invalid_request" });
    expect(JSON.stringify(answer.content)).toContain("`version`");
    expect((await tasksFile(vault)).version).toBe(before.version);
  });

  test("changed since, it is refused with what it is now; at that version it goes in", async () => {
    const { vault, mcp } = await written();
    const { tasks } = await tasksFile(vault);
    const later = { at: new Date("2026-12-24T02:00:00Z"), changeId: "user" };
    await replace(
      vault,
      writeTasksFile(
        changeTask(read((await tasksFile(vault)).text), "訂旅館", { description: "我寫的" }, later),
      ),
    );
    const edit = { vault, id: "訂旅館", description: "agent 寫的", status: "done" };

    expect(await refusalOf(mcp, "update_task", { ...edit, version: "訂旅館-1" })).toEqual({
      error: "version_conflict",
      description: "我寫的",
      version: "user",
    });
    // None of it, the status neither.
    expect((await tasksFile(vault)).tasks[0]?.changes).toHaveLength(
      (tasks[0]?.changes.length ?? 0) + 1,
    );
    expect(await task(mcp, "update_task", { ...edit, version: "user" })).toMatchObject({
      description: "agent 寫的",
      status: "done",
    });
  });

  test("written offline before the task was read, and synced after, it is not lost either", async () => {
    const { vault, mcp } = await agentWith(
      tasksText([["訂旅館", null, [["2026-12-24T03:00:00Z", { day: "2026-12-28" }]]]]),
    );
    const [seen] = (await list(mcp, vault)).tasks;
    await replace(
      vault,
      tasksText([
        [
          "訂旅館",
          null,
          [
            [AT, { description: "離線寫的" }],
            ["2026-12-24T03:00:00Z", { day: "2026-12-28" }],
          ],
        ],
      ]),
    );

    expect(
      await refusalOf(mcp, "update_task", {
        vault,
        id: "訂旅館",
        description: "agent 寫的",
        version: seen?.version,
      }),
    ).toMatchObject({ error: "version_conflict", description: "離線寫的" });
  });

  test("is changed with the version still when only the day, the status or the title was", async () => {
    const { vault, mcp } = await written();
    const { version } = (await list(mcp, vault)).tasks[0] ?? panic("no task");
    await task(mcp, "update_task", { vault, id: "訂旅館", day: null, status: "done" });
    await task(mcp, "update_task", { vault, id: "訂旅館", title: "訂民宿" });

    const edit = { vault, id: "訂旅館", description: "訂好了", version };
    const changed = await task(mcp, "update_task", edit);
    // Sent again, its answer lost: it is that already.
    const again = await task(mcp, "update_task", edit);

    expect(changed).toMatchObject({ title: "訂民宿", status: "done", description: "訂好了" });
    expect(again).toEqual(changed);
  });
});

describe("changing tasks", () => {
  const tooLarge = tasksText([["訂旅館", null], ...many]);

  test("many at a time keeps every one", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", null]]));
    const added = Array.from({ length: 8 }, (_, index) => `任務 ${index}`);

    const answers = await Promise.all([
      ...added.map((title) => call(mcp, "add_task", { vault, title })),
      call(mcp, "update_task", { vault, id: "訂旅館", title: "訂民宿" }),
      call(mcp, "update_task", { vault, id: "訂旅館", day: "2026-12-28" }),
      call(mcp, "update_task", { vault, id: "訂旅館", status: "done" }),
    ]);

    expect(answers.filter(({ isError }) => isError === true)).toEqual([]);
    const { tasks } = await tasksFile(vault);
    expect(tasks.map(({ title }) => title).toSorted()).toEqual([...added, "訂民宿"].toSorted());
    expect(tasks.find(({ id }) => id === "訂旅館")).toMatchObject({
      title: "訂民宿",
      day: "2026-12-28",
      status: "done",
    });
  });

  test("merges with what another device changed meanwhile, both kept", async () => {
    const before = tasksText([["訂旅館", null]]);
    const { vault, mcp } = await agentWith(before);
    // The app, offline, has the file as it was.
    const stamp = { at: new Date("2026-12-24T01:00:00Z"), changeId: "c-app" };
    const ours = writeTasksFile(
      addTask(
        changeTask(read(before), "訂旅館", { day: "2026-12-28" }, stamp),
        { id: "app", title: "app 加的", day: null },
        { ...stamp, changeId: "c-app-2" },
      ),
    );
    await task(mcp, "update_task", { vault, id: "訂旅館", title: "訂民宿" });
    await task(mcp, "add_task", { vault, title: "agent 加的" });

    const { text: theirs } = await tasksFile(vault);
    const merged = mergerFor(TASKS_FILE)?.(theirs, ours);

    const { tasks } = read(merged?._tag === "Ok" ? merged.value : panic("Not merged."));
    expect(tasks.map(({ title }) => title).toSorted()).toEqual([
      "agent 加的",
      "app 加的",
      "訂民宿",
    ]);
    expect(tasks.find(({ id }) => id === "訂旅館")).toMatchObject({
      day: "2026-12-28",
      changes: [{}, { id: "c-app" }, { by: "Claude" }],
    });
  });

  test.each([
    ["cannot be read", "not JSON", { error: "unreadable_tasks_file" }],
    [
      "is from a newer Kushi",
      tasksText([["訂旅館", null]]).replace('"version": 1', '"version": 2'),
      { error: "newer_tasks_file" },
    ],
    [
      "is too large already",
      tooLarge,
      {
        error: "too_large",
        size: new TextEncoder().encode(tooLarge).byteLength,
        limit: NOTE_LIMIT,
      },
    ],
  ])("is refused when the file %s, which stays as it was", async (_, text, error) => {
    const { vault, mcp } = await agentWith(text);

    expect(await refusalOf(mcp, "add_task", { vault, title: "買票" })).toEqual(error);
    expect(await refusalOf(mcp, "update_task", { vault, id: "訂旅館", status: "done" })).toEqual(
      error,
    );

    const kept = await send(ownerToken, "GET", apiPaths.file(vault, TASKS_FILE));
    expect(new TextDecoder().decode(await kept.arrayBuffer())).toBe(text);
  });

  test("goes on from a small file kept in R2, as before the vault kept its text", async () => {
    const { vault, mcp } = await agentWith();
    // An attachment moved there stays one until it is written again.
    const fresh = { "If-None-Match": "*" };
    const text = tasksText([["訂旅館", null]]);
    await send(ownerToken, "PUT", apiPaths.file(vault, "old.json"), text, fresh);
    const move = JSON.stringify({ from: "old.json", to: TASKS_FILE, links: "keep" });
    expect((await send(ownerToken, "POST", apiPaths.move(vault), move)).status).toBe(200);

    await task(mcp, "add_task", { vault, title: "買票" });
    await task(mcp, "update_task", { vault, id: "訂旅館", status: "done" });

    const all = { status: ["open", "done"] };
    expect(await titles(mcp, vault, all)).toEqual(["買票", "訂旅館"]);
  });

  test("is refused when it would make the file too large", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", null]]));
    const before = await tasksFile(vault);

    const title = "長".repeat(NOTE_LIMIT / 3);

    expect(await refusalOf(mcp, "add_task", { vault, title })).toMatchObject({
      error: "too_large",
      limit: NOTE_LIMIT,
    });
    expect((await tasksFile(vault)).version).toBe(before.version);
  });

  test("is refused with only read access, and to a vault the grant does not list", async () => {
    const { vault, mcp } = await agentWith(tasksText([["訂旅館", null]]), "read");
    const other = await createVault(ownerToken, crypto.randomUUID());
    const before = await tasksFile(vault);

    for (const [id, error] of [
      [vault, "forbidden"],
      [other, "not_found"],
    ]) {
      expect(await refusalOf(mcp, "add_task", { vault: id, title: "買票" })).toEqual({ error });
      const update = { vault: id, id: "訂旅館", status: "done" };
      expect(await refusalOf(mcp, "update_task", update)).toEqual({ error });
    }
    expect((await tasksFile(vault)).version).toBe(before.version);
  });
});

describe("the tasks file itself", () => {
  /** A vault with tasks, another file beside theirs and a note, and an agent that may write. */
  const withFiles = async () => {
    const agent = await agentWith(tasksText([["訂旅館", null]]));
    const fresh = { "If-None-Match": "*" };
    for (const path of [".kushi/other.json", "projects/a.md"]) {
      await send(ownerToken, "PUT", apiPaths.file(agent.vault, path), "{}", fresh);
    }
    return { ...agent, before: await tasksFile(agent.vault) };
  };

  test("is not written, created, deleted or moved with the tools for notes, which name those for tasks", async () => {
    const { vault, mcp, before } = await withFiles();
    const version = before.version ?? "";

    for (const [tool, args] of [
      ["write_note", { path: TASKS_FILE, content: "{}", version }],
      ["create_note", { path: TASKS_FILE, content: "{}" }],
      ["delete_note", { path: TASKS_FILE, version }],
      ["append_note", { path: TASKS_FILE, text: "a" }],
      ["move", { from: TASKS_FILE, to: "tasks.json" }],
      ["move", { from: ".kushi", to: "old" }],
      ["move", { from: "projects/a.md", to: TASKS_FILE }],
    ] as const) {
      const refused = await call(mcp, tool, { vault, ...args });
      expect(refused.structuredContent).toEqual({ error: "use_task_tools" });
      expect(refused.isError).toBe(true);
      for (const name of ["list_tasks", "add_task", "update_task"]) {
        expect(JSON.stringify(refused.content)).toContain(name);
      }
    }
    expect((await tasksFile(vault)).version).toBe(version);
  });

  test("is not made with them where there is none, nor a folder in its place", async () => {
    const { vault, mcp } = await agentWith();
    await call(mcp, "create_note", { vault, path: "mine/tasks.json", content: "{}" });

    for (const [tool, args] of [
      ["create_note", { path: TASKS_FILE, content: "{}" }],
      ["create_note", { path: `${TASKS_FILE}/a.md`, content: "a" }],
      ["create_note", { path: ".kushi", content: "{}" }],
      ["append_note", { path: `${TASKS_FILE}/a.md`, text: "a" }],
      ["move", { from: "mine/tasks.json", to: TASKS_FILE }],
      ["move", { from: "mine/tasks.json", to: `${TASKS_FILE}/a.json` }],
      ["move", { from: "mine", to: ".kushi" }],
    ] as const) {
      expect(await refusalOf(mcp, tool, { vault, ...args })).toEqual({ error: "use_task_tools" });
    }
    const listed = await call(mcp, "list_notes", { vault, recursive: true });
    expect(parsed(listed, LISTING).entries.map(({ path }) => path)).toEqual([
      "mine",
      "mine/tasks.json",
    ]);
  });

  test("is still read, and put back from its history or the trash", async () => {
    const { vault, mcp, before } = await withFiles();
    const path = TASKS_FILE;
    const file = await call(mcp, "read_file", { vault, path });
    expect(file.structuredContent).toMatchObject({ version: before.version, kind: "text" });
    const history = parsed(await call(mcp, "note_history", { vault, path }), HISTORY);
    const id = history.versions.at(-1)?.id;
    const restore = async () => {
      const { version } = await tasksFile(vault);
      const restored = await call(mcp, "restore_note_version", { vault, path, id, version });
      expect(restored.isError).toBeFalsy();
    };
    // The tasks file has one version a day, but for what is put back, which starts another.
    await restore();
    await task(mcp, "update_task", { vault, id: "訂旅館", status: "done" });
    expect((await tasksFile(vault)).text).not.toBe(before.text);
    await restore();
    expect((await tasksFile(vault)).text).toBe(before.text);

    const now = (await tasksFile(vault)).version ?? "";
    const gone = await send(ownerToken, "DELETE", apiPaths.file(vault, path), undefined, {
      "If-Match": now,
    });
    expect(gone.ok).toBe(true);
    const [trashed] = parsed(await call(mcp, "list_trash", { vault }), TRASH).files;
    const back = await call(mcp, "restore_from_trash", { vault, id: trashed?.id });
    expect(back.isError).toBeFalsy();
    expect((await tasksFile(vault)).text).toBe(before.text);
  });

  test("is alone in this: the files beside it and notes are changed as ever", async () => {
    const { vault, mcp } = await withFiles();

    for (const [tool, args] of [
      ["create_note", { path: ".kushi/new.json", content: "{}" }],
      ["move", { from: ".kushi/other.json", to: ".kushi/tasks.json.bak" }],
      ["move", { from: "projects/a.md", to: ".kushi/a.md" }],
      ["create_note", { path: "tasks.json", content: "{}" }],
    ] as const) {
      expect((await call(mcp, tool, { vault, ...args })).isError).toBeFalsy();
    }
  });

  test("is written by the app through the API as ever", async () => {
    const { vault, before } = await withFiles();
    const text = tasksText([["app 寫的", null]]);

    const written = await send(ownerToken, "PUT", apiPaths.file(vault, TASKS_FILE), text, {
      "If-Match": before.version ?? "",
    });

    expect(written.ok).toBe(true);
    expect((await tasksFile(vault)).text).toBe(text);
  });
});

describe("moving a folder tasks are linked to", () => {
  const linked = (...folders: readonly string[]): string =>
    folders.reduce(
      (text, folder, index) => {
        const path = parseNotePath(folder);
        const edit = { folder: path._tag === "Ok" ? path.value : panic("not a path") };
        const stamp = { at: new Date(Date.UTC(2026, 11, 2, 0, index)), changeId: "link" };
        return writeTasksFile(changeTask(read(text), folder, edit, stamp));
      },
      tasksText(folders.map((folder) => [folder, null])),
    );
  /** An agent on a vault with a note in each folder. */
  const withFolders = async (text = linked("專案/菜", "專案2")) => {
    const agent = await agentWith(text);
    for (const path of ["專案/菜/README.md", "專案2/README.md"]) {
      await call(agent.mcp, "create_note", { vault: agent.vault, path, content: "" });
    }
    return agent;
  };
  /** What was done to each task since it was linked. */
  const sinceLinked = async (vault: string) =>
    (await tasksFile(vault)).tasks.map(({ changes }) =>
      changes.slice(2).map(({ set, by }) => ({ set, by })),
    );

  test("has them follow in the same step, as one change by the agent's client", async () => {
    const { vault, mcp } = await withFolders();

    const moved = await call(mcp, "move", { vault, from: "專案", to: "封存/專案" });

    expect(moved.structuredContent).toEqual({ rewritten: [] });
    expect(await sinceLinked(vault)).toEqual([
      [{ set: { folder: "封存/專案/菜" }, by: "Claude" }],
      [],
    ]);
  });

  test("a note moved is linked to from descriptions where it is, by the agent's client, and it says so", async () => {
    const { vault, mcp } = await withFolders();
    const description = "[[專案2/README|土]]";
    const { id } = await task(mcp, "add_task", { vault, title: "買土", description });

    const from = "專案2/README.md";
    const moved = await call(mcp, "move", { vault, from, to: "專案2/土.md" });

    expect(moved.structuredContent).toEqual({
      rewritten: [],
      descriptions: { rewritten: 1, left: false },
    });
    const after = (await tasksFile(vault)).tasks.find((one) => one.id === id);
    expect(after?.description).toBe("[[專案2/土|土]]");
    expect(after?.changes.at(-1)).toMatchObject({ by: "Claude" });
  });

  test("from the app is a change by nobody, and a move refused is none", async () => {
    const { vault, mcp } = await withFolders();
    const move = (from: string, to: string) =>
      send(
        ownerToken,
        "POST",
        apiPaths.move(vault),
        JSON.stringify({ from, to, links: "rewrite" }),
      );

    expect((await move("專案", "專案2")).status).toBe(409);
    expect((await call(mcp, "move", { vault, from: "沒有", to: "b" })).isError).toBe(true);
    expect(await sinceLinked(vault)).toEqual([[], []]);

    expect((await move("專案", "舊")).status).toBe(200);
    expect(await sinceLinked(vault)).toEqual([[{ set: { folder: "舊/菜" }, by: undefined }], []]);
  });

  test("goes on from a small file kept in R2, and moves all the same when R2 does not have it", async () => {
    const { vault, mcp } = await agentWith();
    const text = linked("菜");
    const fresh = { "If-None-Match": "*" };
    await send(ownerToken, "PUT", apiPaths.file(vault, "old.json"), text, fresh);
    await send(ownerToken, "PUT", apiPaths.file(vault, "菜/README.md"), "", fresh);
    const aside = JSON.stringify({ from: "old.json", to: TASKS_FILE, links: "keep" });
    await send(ownerToken, "POST", apiPaths.move(vault), aside);
    const hash = sha256Hex(new TextEncoder().encode(text));

    const object = await env.ATTACHMENTS.get(hash);
    const bytes = await object?.arrayBuffer();
    await env.ATTACHMENTS.delete(hash);
    const unread = await call(mcp, "move", { vault, from: "菜", to: "甲" });
    await env.ATTACHMENTS.put(hash, bytes ?? panic("not in R2"));
    expect(unread.structuredContent).toMatchObject({ descriptions: { rewritten: 0, left: true } });
    expect(await sinceLinked(vault)).toEqual([[]]);

    await call(mcp, "move", { vault, from: "甲", to: "菜" });
    await call(mcp, "move", { vault, from: "菜", to: "乙" });
    expect(await sinceLinked(vault)).toEqual([[{ set: { folder: "乙" }, by: "Claude" }]]);
  });
});

/** The tasks file of the subtasks below: 種菜 › 買齊 › 買土, and 澆水 done under 種菜; 旅行 is another. */
const garden = (edits: Readonly<Record<string, readonly TaskEdit[]>> = {}): string => {
  const parents: Readonly<Record<string, string>> = { 買齊: "種菜", 買土: "買齊", 澆水: "種菜" };
  const done: Readonly<Record<string, readonly TaskEdit[]>> = { 澆水: [{ status: "done" }] };
  return tasksText(
    ["種菜", "買齊", "買土", "澆水", "旅行"].map((title, index): Made => {
      const parent = parents[title];
      const all = [
        ...(parent === undefined ? [] : [{ parent }]),
        ...(done[title] ?? []),
        ...(edits[title] ?? []),
      ];
      return [
        title,
        null,
        all.map((edit, nth) => [`2026-12-0${index + 2}T0${nth}:00:00Z`, edit] as const),
      ];
    }),
  );
};

describe("subtasks", () => {
  test("say what they are under, and are listed of one task, right under it, whatever their status", async () => {
    const { vault, mcp } = await agentWith(garden());

    const all = (await list(mcp, vault, { status: ["open", "done"] })).tasks;

    expect(all.map(({ title, parent }) => [title, parent])).toEqual([
      ["旅行", null],
      ["買土", "買齊"],
      ["買齊", "種菜"],
      ["種菜", null],
      ["澆水", "種菜"],
    ]);
    expect(await titles(mcp, vault, { parent: "種菜" })).toEqual(["買齊", "澆水"]);
    expect(await titles(mcp, vault, { parent: "種菜", status: ["open"] })).toEqual(["買齊"]);
    expect(await titles(mcp, vault, { parent: "旅行" })).toEqual([]);
  });

  test("of a deleted task are under none, and are not listed of it", async () => {
    const { vault, mcp } = await agentWith(garden({ 買齊: [{ deleted: true }] }));

    const [soil] = (await list(mcp, vault)).tasks.filter(({ id }) => id === "買土");

    expect(soil?.parent).toBeNull();
    for (const parent of ["買齊", "沒有的"]) {
      expect(await refusalOf(mcp, "list_tasks", { vault, parent })).toEqual({
        error: "parent_not_found",
      });
    }
  });

  test("are added under a task, also one that is done, by the client's name", async () => {
    const { vault, mcp } = await agentWith(garden());

    const added = await task(mcp, "add_task", { vault, title: "買盆", parent: "買齊" });
    const late = await task(mcp, "add_task", { vault, title: "收水管", parent: "澆水" });

    expect([added.parent, late.parent]).toEqual(["買齊", "澆水"]);
    const { tasks } = await tasksFile(vault);
    expect(tasks.find(({ id }) => id === added.id)?.changes).toMatchObject([
      { by: "Claude", set: { title: "買盆", parent: "買齊" } },
    ]);
    expect(await titles(mcp, vault, { parent: "買齊" })).toEqual(["買盆", "買土"]);
  });

  test("are not added under a task that is not there, and no file is made", async () => {
    const { vault, mcp } = await agentWith();

    expect(await refusalOf(mcp, "add_task", { vault, title: "買盆", parent: "沒有的" })).toEqual({
      error: "parent_not_found",
    });
    const listed = await call(mcp, "list_notes", { vault, recursive: true });
    expect(parsed(listed, LISTING).entries).toEqual([]);
  });

  test("are moved under another task with all below them, and out of it", async () => {
    const { vault, mcp } = await agentWith(garden());

    const moved = await task(mcp, "update_task", { vault, id: "買齊", parent: "旅行" });
    const out = await task(mcp, "update_task", { vault, id: "買土", parent: null });

    expect([moved.parent, out.parent]).toEqual(["旅行", null]);
    const { tasks } = await tasksFile(vault);
    expect(tasks.map(({ id, parent }) => [id, parent])).toEqual([
      ["種菜", null],
      ["買齊", "旅行"],
      ["買土", null],
      ["澆水", "種菜"],
      ["旅行", null],
    ]);
    expect(tasks[1]?.changes.at(-1)).toMatchObject({ by: "Claude", set: { parent: "旅行" } });
  });

  test.each([
    ["itself", "種菜", "種菜", "parent_below_task"],
    ["one below it", "種菜", "買土", "parent_below_task"],
    ["one not there", "旅行", "沒有的", "parent_not_found"],
    ["a deleted one", "買齊", "旅行", "parent_not_found"],
    ["one that is done", "旅行", "澆水", "parent_finished"],
  ])("are not moved under %s, nor is anything else changed", async (_, id, parent, error) => {
    const deleted = garden(parent === "旅行" ? { 旅行: [{ deleted: true }] } : {});
    const { vault, mcp } = await agentWith(deleted);
    const before = await tasksFile(vault);

    const refused = await refusalOf(mcp, "update_task", { vault, id, parent, title: "改了" });

    expect(refused).toEqual({ error });
    expect((await tasksFile(vault)).version).toBe(before.version);
  });

  test("stay where they are under a task done since, when told what they are under already", async () => {
    const { vault, mcp } = await agentWith(garden({ 買齊: [{ status: "done" }] }));

    const same = await task(mcp, "update_task", { vault, id: "買土", parent: "買齊", title: "土" });

    expect(same).toMatchObject({ parent: "買齊", title: "土" });
  });
});

describe("finishing a task with open ones below it", () => {
  const statuses = async (vault: string) =>
    (await tasksFile(vault)).tasks.map(({ id, status }) => `${id} ${status}`);

  test.each(["done", "cancelled"])(
    "is refused when not told what becomes of them, naming each: %s",
    async (status) => {
      const { vault, mcp } = await agentWith(garden());
      const before = await tasksFile(vault);

      const answer = await call(mcp, "update_task", { vault, id: "種菜", status, title: "改了" });

      expect(answer.isError).toBe(true);
      expect(answer.structuredContent).toEqual({
        error: "open_tasks_below",
        tasks: [
          { id: "買齊", title: "買齊" },
          { id: "買土", title: "買土" },
        ],
      });
      const said = JSON.stringify(answer.content);
      for (const part of ["買齊", "買土", "`open_tasks_below`"]) expect(said).toContain(part);
      expect((await tasksFile(vault)).version).toBe(before.version);
    },
  );

  test.each([
    ["done", "mark_done", ["買齊 done", "買土 done"]],
    ["done", "cancel", ["買齊 cancelled", "買土 cancelled"]],
    ["done", "leave_open", ["買齊 open", "買土 open"]],
    ["cancelled", "cancel", ["買齊 cancelled", "買土 cancelled"]],
    ["cancelled", "leave_open", ["買齊 open", "買土 open"]],
  ])("%s with %s does that, in one write by the client's name", async (status, below, become) => {
    const { vault, mcp } = await agentWith(garden());
    const { tasks: before } = await tasksFile(vault);

    await task(mcp, "update_task", { vault, id: "種菜", status, open_tasks_below: below });

    // What was done already stays as it was.
    expect(await statuses(vault)).toEqual([`種菜 ${status}`, ...become, "澆水 done", "旅行 open"]);
    const { tasks } = await tasksFile(vault);
    const made = tasks.flatMap(({ changes }, index) =>
      changes.slice(before[index]?.changes.length),
    );
    expect(made).toHaveLength(below === "leave_open" ? 1 : 3);
    expect(made.every(({ by }) => by === "Claude")).toBe(true);
    expect(new Set(made.map(({ id }) => id)).size).toBe(made.length);
    // Sent again, it changes nothing.
    const { version } = await tasksFile(vault);
    await task(mcp, "update_task", { vault, id: "種菜", status, open_tasks_below: below });
    expect((await tasksFile(vault)).version).toBe(version);
  });

  test("needs no word when all below are finished, and reopening leaves them", async () => {
    const { vault, mcp } = await agentWith(garden({ 買土: [{ status: "done" }] }));

    await task(mcp, "update_task", { vault, id: "買齊", status: "done" });
    await task(mcp, "update_task", { vault, id: "種菜", status: "done" });
    await task(mcp, "update_task", { vault, id: "種菜", status: "open" });

    expect(await statuses(vault)).toEqual([
      "種菜 open",
      "買齊 done",
      "買土 done",
      "澆水 done",
      "旅行 open",
    ]);
  });

  test("is refused when they would be done though it is cancelled, or it is not finished", async () => {
    const { vault, mcp } = await agentWith(garden());

    for (const edit of [
      { status: "cancelled", open_tasks_below: "mark_done" },
      { status: "open", open_tasks_below: "cancel" },
      { title: "改了", open_tasks_below: "leave_open" },
    ]) {
      expect(await refusalOf(mcp, "update_task", { vault, id: "種菜", ...edit })).toEqual({
        error: "invalid_request",
      });
    }
  });
});

describe("linking a task to a folder", () => {
  const settings = (taskFolders: object, version = 1): string =>
    JSON.stringify({ version, changedAt: "2026-12-01T00:00:00.000Z", taskFolders });
  /** An agent on a vault with 種菜, described, 旅行, and the files given. */
  const withFiles = async (
    files: Readonly<Record<string, string>> = {},
    description = "想吃[[番茄]]",
  ) => {
    const agent = await agentWith(garden({ 種菜: [{ description }] }));
    for (const [path, text] of Object.entries(files)) {
      const fresh = { "If-None-Match": "*" };
      const put = await send(ownerToken, "PUT", apiPaths.file(agent.vault, path), text, fresh);
      expect(put.status).toBe(201);
    }
    return agent;
  };
  const link = (vault: string, folder: string | null, more: Record<string, unknown> = {}) => ({
    vault,
    id: "種菜",
    folder,
    ...more,
  });
  const note = async (mcp: Client, vault: string, path: string) =>
    parsed(await call(mcp, "read_note", { vault, path }), NOTE).content;
  const paths = async (mcp: Client, vault: string) =>
    parsed(await call(mcp, "list_notes", { vault, recursive: true }), LISTING).entries.map(
      ({ path }) => path,
    );
  const change = async (vault: string) => (await tasksFile(vault)).tasks[0]?.changes.at(-1);

  test("that is new makes it with those above it and its main note, the description moved there", async () => {
    const { vault, mcp } = await withFiles();

    const linked = await task(mcp, "update_task", link(vault, "專案/陽台種菜", { title: "陽台" }));

    expect(linked).toMatchObject({
      title: "陽台",
      description: "",
      folder: "專案/陽台種菜",
      mainNote: "專案/陽台種菜/README.md",
      mainNoteCreated: true,
    });
    expect(await note(mcp, vault, "專案/陽台種菜/README.md")).toBe("想吃[[番茄]]\n");
    expect(await change(vault)).toMatchObject({
      by: "Claude",
      set: { title: "陽台", folder: "專案/陽台種菜", description: "" },
      movedDescription: "種菜-1",
    });
    const [listed] = (await list(mcp, vault)).tasks.filter(({ id }) => id === "種菜");
    const { mainNoteCreated: _, ...now } = linked;
    expect(listed).toEqual(now);
    // Sent again, it changes nothing, and tells of no note made.
    const { version } = await tasksFile(vault);
    expect(await task(mcp, "update_task", link(vault, "專案/陽台種菜"))).toEqual(now);
    expect((await tasksFile(vault)).version).toBe(version);
    expect(await note(mcp, vault, "專案/陽台種菜/README.md")).toBe("想吃[[番茄]]\n");
  });

  test("with a main note adds the description at its end, its links to the same files", async () => {
    const { vault, mcp } = await withFiles(
      { "菜/readme.md": "# 菜\n", "菜/圖.png": "a", "圖.png": "b" },
      "見 ![](./圖.png)",
    );

    const linked = await task(mcp, "update_task", link(vault, "菜"));

    expect(linked).toMatchObject({ folder: "菜", mainNote: "菜/readme.md" });
    expect(linked.mainNoteCreated).toBeUndefined();
    expect(await note(mcp, vault, "菜/readme.md")).toBe("# 菜\n\n見 ![](../圖.png)\n");
  });

  test("again moves there what another device wrote as the description since", async () => {
    const { vault, mcp } = await withFiles();
    await task(mcp, "update_task", link(vault, "菜"));
    const { text, version } = await tasksFile(vault);
    const stamp = { at: new Date("2027-01-01T00:00:00Z"), changeId: "phone" };
    const since = writeTasksFile(
      changeTask(read(text), "種菜", { description: "手機寫的" }, stamp),
    );
    const match = { "If-Match": version ?? "" };
    await send(ownerToken, "PUT", apiPaths.file(vault, TASKS_FILE), since, match);

    const again = await task(mcp, "update_task", link(vault, "菜"));

    expect(again.description).toBe("");
    expect(await note(mcp, vault, "菜/README.md")).toBe("想吃[[番茄]]\n\n手機寫的\n");
  });

  test("without one makes it from the template of the settings, with the user's day in it", async () => {
    const { vault, mcp } = await withFiles({
      "菜/土.md": "土",
      "範本/專案.md": "# 目標\n{{date}}\n",
      ".kushi/settings.json": settings({ template: "範本/專案.md" }),
    });
    const before = await tasksFile(vault);

    const refused = await call(mcp, "update_task", link(vault, "菜"));
    expect(refused.structuredContent).toEqual({ error: "today_needed" });
    expect(JSON.stringify(refused.content)).toContain("`today`");
    expect((await tasksFile(vault)).version).toBe(before.version);
    const linked = await task(mcp, "update_task", link(vault, "菜", { today: "2026-12-24" }));

    expect(linked.mainNoteCreated).toBe(true);
    expect(await note(mcp, vault, "菜/README.md")).toBe("# 目標\n2026-12-24\n\n想吃[[番茄]]\n");
  });

  test("goes on without a template that is gone, but not with settings it cannot read", async () => {
    const gone = await withFiles({ ".kushi/settings.json": settings({ template: "沒有.md" }) });
    const newer = await withFiles({ ".kushi/settings.json": settings({}, 2) });
    const broken = await withFiles({ ".kushi/settings.json": "{", "菜/README.md": "" });

    await task(gone.mcp, "update_task", link(gone.vault, "菜"));
    expect(await note(gone.mcp, gone.vault, "菜/README.md")).toBe("想吃[[番茄]]\n");
    expect(await refusalOf(newer.mcp, "update_task", link(newer.vault, "菜"))).toEqual({
      error: "newer_settings_file",
    });
    expect(await refusalOf(broken.mcp, "update_task", link(broken.vault, "新"))).toEqual({
      error: "unreadable_settings_file",
    });
    expect(await paths(broken.mcp, broken.vault)).not.toContain("新");
    // One there is needs none of them.
    await task(broken.mcp, "update_task", link(broken.vault, "菜"));
  });

  test("another task has is refused, naming it; a deleted task's is not", async () => {
    const { vault, mcp } = await withFiles();
    await task(mcp, "update_task", { vault, id: "旅行", folder: "專案/旅行" });
    const before = await tasksFile(vault);

    const refused = await call(mcp, "update_task", link(vault, "專案/旅行"));

    expect(refused.structuredContent).toEqual({
      error: "folder_linked",
      task: { id: "旅行", title: "旅行" },
    });
    expect(JSON.stringify(refused.content)).toContain("旅行");
    expect((await tasksFile(vault)).version).toBe(before.version);
    expect(await note(mcp, vault, "專案/旅行/README.md")).toBe("");

    const stamp = { at: new Date("2027-01-01T00:00:00Z"), changeId: "gone" };
    const deleted = writeTasksFile(changeTask(read(before.text), "旅行", { deleted: true }, stamp));
    const match = { "If-Match": before.version ?? "" };
    await send(ownerToken, "PUT", apiPaths.file(vault, TASKS_FILE), deleted, match);
    const linked = await task(mcp, "update_task", link(vault, "專案/旅行"));
    expect(linked.mainNote).toBe("專案/旅行/README.md");
  });

  test.each([
    ["the vault's own folder", ".kushi/菜", { error: "invalid_request" }],
    ["one hidden", "專案/.菜", { error: "invalid_request" }],
    ["one outside the vault", "../菜", { error: "invalid_request" }],
    ["no path", "/", { error: "invalid_request" }],
    ["one with a blank name", "專案/ /菜", { error: "invalid_request" }],
    ["a file", "專案/土.md", { error: "path_taken", path: "專案/土.md" }],
    ["one in a file", "專案/土.md/菜", { error: "path_taken", path: "專案/土.md" }],
    ["one whose main note is a folder", "怪", { error: "path_taken", path: "怪/README.md" }],
    ["one named as another but for case", "Garden", { error: "similar_name", path: "garden" }],
    ["one whose main note is not text", "亂", { error: "not_text", path: "亂/README.md" }],
  ])("refuses %s, and changes nothing", async (_, folder, error) => {
    const { vault, mcp } = await withFiles({
      "專案/土.md": "土",
      "怪/README.md/a.md": "a",
      "garden/a.md": "a",
    });
    const latin1 = new Uint8Array([0x23, 0xe9]);
    const fresh = { "If-None-Match": "*" };
    await send(ownerToken, "PUT", apiPaths.file(vault, "亂/README.md"), latin1, fresh);
    const before = [await tasksFile(vault), await paths(mcp, vault)];

    expect(await refusalOf(mcp, "update_task", link(vault, folder))).toEqual(error);

    expect([await tasksFile(vault), await paths(mcp, vault)]).toEqual(before);
  });

  test("is the folder there is, however its name is composed", async () => {
    const { vault, mcp } = await withFiles({ "caf\u0065\u0301/README.md": "a" });

    const linked = await task(mcp, "update_task", link(vault, "caf\u00e9"));

    expect(linked.folder).toBe("caf\u0065\u0301");
  });

  test("changes neither when one of the two would be too large", async () => {
    const { vault, mcp } = await withFiles({ "菜/README.md": "a".repeat(NOTE_LIMIT - 5) });
    const before = await tasksFile(vault);

    const long = "長".repeat(NOTE_LIMIT / 3);
    expect(await refusalOf(mcp, "update_task", link(vault, "菜"))).toMatchObject({
      error: "main_note_too_large",
      path: "菜/README.md",
      limit: NOTE_LIMIT,
    });
    expect(await refusalOf(mcp, "update_task", link(vault, "新", { title: long }))).toMatchObject({
      error: "too_large",
    });

    expect((await tasksFile(vault)).version).toBe(before.version);
    expect(await paths(mcp, vault)).not.toContain("新");
  });

  test("taken back leaves the files, and the task a blank description of its own", async () => {
    const { vault, mcp } = await withFiles();
    await task(mcp, "update_task", link(vault, "菜"));

    const unlinked = await task(mcp, "update_task", link(vault, null));

    expect(unlinked).toMatchObject({ folder: null, mainNote: null, description: "" });
    expect(await note(mcp, vault, "菜/README.md")).toBe("想吃[[番茄]]\n");
    expect(await change(vault)).toMatchObject({ by: "Claude", set: { folder: null } });
    const own = { vault, id: "種菜", description: "新的", version: unlinked.version };
    expect(await task(mcp, "update_task", own)).toMatchObject({ description: "新的" });
  });

  test("has its description refused from then on, naming the main note", async () => {
    const { vault, mcp } = await withFiles();
    const { version } = await task(mcp, "update_task", link(vault, "菜"));
    const before = await tasksFile(vault);
    const edit = { vault, id: "種菜", description: "agent 寫的", version, status: "open" };

    const refused = await call(mcp, "update_task", edit);

    expect(refused.structuredContent).toEqual({
      error: "described_by_main_note",
      folder: "菜",
      mainNote: "菜/README.md",
    });
    expect(JSON.stringify(refused.content)).toContain("菜/README.md");
    // At once, not only when it is sent again with a version.
    const { version: _, ...without } = edit;
    expect((await call(mcp, "update_task", without)).structuredContent).toEqual(
      refused.structuredContent,
    );
    expect((await tasksFile(vault)).version).toBe(before.version);

    // Its folder gone, there is no main note to name.
    await call(mcp, "delete_note", { vault, path: "菜/README.md", version: "x" });
    const file = parsed(await call(mcp, "read_note", { vault, path: "菜/README.md" }), NOTE);
    await call(mcp, "delete_note", { vault, path: "菜/README.md", version: file.version });
    expect(await refusalOf(mcp, "update_task", edit)).toMatchObject({ mainNote: null });
    const again = await task(mcp, "update_task", link(vault, "菜"));
    expect(again).toMatchObject({ mainNote: "菜/README.md", mainNoteCreated: true });
  });

  test("does not go with a new description, which would be in two places", async () => {
    const { vault, mcp } = await withFiles();
    const edit = link(vault, "菜", { description: "新的", version: "種菜-1" });

    expect(await refusalOf(mcp, "update_task", edit)).toEqual({ error: "invalid_request" });
    expect(await paths(mcp, vault)).not.toContain("菜");
  });
});

test("the tools for tasks tell agents to leave the user's words, and that a checkbox is only text", async () => {
  const { mcp } = await agentWith();
  const { tools } = await mcp.listTools();
  const says = (tool: string) => tools.find(({ name }) => name === tool)?.description ?? "";

  for (const tool of ["list_tasks", "update_task"]) {
    expect(says(tool)).toContain("do not rewrite or remove any of it unless the user asks");
    expect(says(tool)).toContain("A checkbox written there is only text");
    expect(says(tool)).toContain("`mainNote`");
  }
});
