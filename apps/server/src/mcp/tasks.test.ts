// The MCP tools for tasks (任務) over the Worker's /mcp, with the MCP SDK's
// client, as in mcp.test.ts; what they did is read from the tasks file.
import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  addTask,
  changeTask,
  emptyTasksFile,
  writeTasksFile,
} from "@kushi/core/core/tasks/index.ts";
import type { TaskEdit } from "@kushi/core/core/tasks/index.ts";
import { apiPaths } from "@kushi/core/sync/http-server-vault.ts";
import { call as send } from "../access/testing.ts";
import {
  authorize,
  type Browser,
  createVault,
  routeFetchToWorker,
  signedInOwner,
} from "../oauth/testing.ts";
import { FOUND_TASKS, LISTING, mcpClient, parsed, registerMcpClient } from "./testing.ts";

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
        { id: "過期", title: "過期", status: "open", day: "2026-12-21" },
        { id: "下週", title: "下週", status: "open", day: "2026-12-28" },
        { id: "沒日期新", title: "沒日期新", status: "open", day: null },
        { id: "沒日期舊", title: "沒日期舊", status: "open", day: null },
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
        id: "中午取消",
        title: "中午取消",
        status: "cancelled",
        day: "2026-12-20",
        finishedAt: "2026-12-24T04:00:00.000Z",
      },
      {
        id: "一早完成",
        title: "一早完成",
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
