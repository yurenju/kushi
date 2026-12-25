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
  description: "",
  version: `${title}-0`,
  status: "open",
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
    const open = { description: "", status: "open" };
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
    expect((await call(mcp, "move", { vault, from: "菜", to: "甲" })).isError).toBeFalsy();
    await env.ATTACHMENTS.put(hash, bytes ?? panic("not in R2"));
    expect(await sinceLinked(vault)).toEqual([[]]);

    await call(mcp, "move", { vault, from: "甲", to: "菜" });
    await call(mcp, "move", { vault, from: "菜", to: "乙" });
    expect(await sinceLinked(vault)).toEqual([[{ set: { folder: "乙" }, by: "Claude" }]]);
  });
});
