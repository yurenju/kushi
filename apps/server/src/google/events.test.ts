import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { eventsPath, type EventsBody, parseEventsBody } from "@kushi/core/sync/events-http.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { call, createIntegrationKey } from "../access/testing.ts";
import { captureLog } from "../diagnostics/testing.ts";
import { registerMcpClient } from "../mcp/testing.ts";
import { authorize, type Browser, createVault, signedInOwner } from "../oauth/testing.ts";
import { addressIn, type FakeGoogle, fakeGoogle, INVALID_GRANT, SCOPE_GONE } from "./testing.ts";

let owner: Browser;
let token = "";
let google: FakeGoogle;
beforeAll(async () => {
  owner = await signedInOwner();
  token = (await authorize(owner, { access: "read", vaults: "all" })).access_token;
});
beforeEach(async () => {
  google = fakeGoogle();
  await owner.send("/auth/google", { method: "DELETE" });
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
});

const link = async (): Promise<void> => {
  const address = await addressIn(await owner.postJson("/auth/google/connect"));
  await owner.get(`/auth/google/callback?state=${address.searchParams.get("state")}&code=a-code`);
};
const ask = (bearer = token, path = eventsPath("2026-12-27", "2027-01-02")): Promise<Response> =>
  call(bearer, "GET", path);
const read = async (): Promise<EventsBody> => {
  const response = await ask();
  expect(response.status).toBe(200);
  return parseEventsBody(await response.json()) ?? panic("Not an answer about events.");
};
const eventsRead = async () => {
  const body = await read();
  return body.state === "on" ? body.events : panic(`The state is ${body.state}.`);
};
const ME = "me@example.com";
const HOLIDAYS = "holidays@group.example";
/** An hour of an evening, as Google gives it. */
const evening = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  status: "confirmed",
  summary: "晚餐",
  start: { dateTime: "2026-12-30T18:30:00+08:00" },
  end: { dateTime: "2026-12-30T20:00:00+08:00" },
  ...more,
});

describe("the events of some days", () => {
  it("are those of the calendars chosen, with what a screen shows and no more", async () => {
    await link();
    google.events.set(ME, [
      evening("a", {
        location: "車站",
        description: "<p>帶<b>傘</b></p><p>不要遲到</p>",
        htmlLink: "https://www.google.com/calendar/event?eid=a",
        attendees: [{ self: true, responseStatus: "accepted" }],
        creator: { email: "someone@example.com" },
      }),
    ]);
    google.events.set(HOLIDAYS, [
      { id: "b", summary: "元旦", start: { date: "2027-01-01" }, end: { date: "2027-01-02" } },
    ]);
    google.events.set("family@group.example", [evening("c")]);
    expect(await (await ask()).json()).toEqual({
      state: "on",
      calendars: [
        { id: ME, name: ME, color: "#039be5" },
        { id: HOLIDAYS, name: "假日", color: "#8e24aa" },
      ],
      events: [
        {
          id: "a",
          calendar: ME,
          title: "晚餐",
          when: {
            _tag: "Times",
            start: Date.parse("2026-12-30T10:30:00Z"),
            end: Date.parse("2026-12-30T12:00:00Z"),
          },
          location: "車站",
          description: "帶傘\n不要遲到",
          link: "https://www.google.com/calendar/event?eid=a",
        },
        {
          id: "b",
          calendar: HOLIDAYS,
          title: "元旦",
          when: { _tag: "Days", first: "2027-01-01", last: "2027-01-01" },
        },
      ],
      unread: [],
    });
  });

  it("are asked for with each repeat by itself, wide enough for any time zone", async () => {
    await link();
    await read();
    const query = Object.fromEntries(google.to("/events")[0]?.url.searchParams ?? []);
    expect(query).toMatchObject({
      singleEvents: "true",
      timeMin: "2026-12-26T00:00:00Z",
      timeMax: "2027-01-04T00:00:00Z",
    });
  });

  it("are all of them, however many pages Google gives them in", async () => {
    await link();
    google.pageSize = 2;
    google.events.set(
      ME,
      ["a", "b", "c", "d", "e"].map((id) => evening(id)),
    );
    expect((await eventsRead()).map(({ id }) => id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("leave out the cancelled, those declined, and where someone works", async () => {
    await link();
    google.events.set(ME, [
      evening("cancelled", { status: "cancelled" }),
      evening("declined", { attendees: [{ self: true, responseStatus: "declined" }] }),
      evening("working", { eventType: "workingLocation" }),
      evening("theirs", { attendees: [{ responseStatus: "declined" }] }),
      evening("maybe", { attendees: [{ self: true, responseStatus: "tentative" }] }),
    ]);
    // Someone else's calendar has what they declined: the person themselves did not.
    google.events.set(HOLIDAYS, [
      evening("shared", { attendees: [{ self: true, responseStatus: "declined" }] }),
    ]);
    expect((await eventsRead()).map(({ id }) => id)).toEqual(["theirs", "maybe", "shared"]);
  });

  it("tell one without a title from one of which only the time may be seen", async () => {
    google.calendars = [
      { id: ME, primary: true, selected: true, accessRole: "owner" },
      { id: "busy", selected: true, accessRole: "freeBusyReader" },
      { id: "shared", selected: true, accessRole: "reader" },
    ];
    await link();
    google.events.set(ME, [evening("mine", { summary: undefined })]);
    google.events.set("busy", [evening("busy", { summary: undefined })]);
    google.events.set("shared", [
      evening("private", { summary: undefined, visibility: "private" }),
      evening("untitled", { summary: undefined }),
    ]);
    expect((await eventsRead()).map(({ id, busy }) => [id, busy])).toEqual([
      ["mine", undefined],
      ["busy", true],
      ["private", true],
      ["untitled", undefined],
    ]);
  });

  it("come from a calendar hidden in Google Calendar's own list too", async () => {
    google.calendars.push({ id: "hidden", selected: true, hidden: true, accessRole: "reader" });
    await link();
    google.events.set("hidden", [evening("a")]);
    expect((await eventsRead()).map(({ id }) => id)).toEqual(["a"]);
  });

  it("still come from the other calendars when one cannot be read", async () => {
    await link();
    google.events.set(ME, [evening("a")]);
    google.failing.set(HOLIDAYS, { status: 404 });
    expect(await read()).toMatchObject({ events: [{ id: "a" }], unread: [HOLIDAYS] });
  });

  it("name days that make sense, and not too many", async () => {
    for (const path of [
      "/api/events",
      "/api/events?first=2026-12-01&last=soon",
      eventsPath("2026-12-02", "2026-12-01"),
      eventsPath("2026-01-01", "2026-12-31"),
    ]) {
      expect((await ask(token, path)).status).toBe(400);
    }
    expect((await ask(token, eventsPath("2026-12-01", "2027-01-31"))).status).toBe(200);
  });
});

describe("the state of the link", () => {
  it("is off while no Google account is linked", async () => {
    expect(await read()).toEqual({ state: "off" });
  });

  it("asks to link again once the authorization is gone", async () => {
    await link();
    google.stale.add("access-1");
    google.failing.set("token", INVALID_GRANT);
    expect(await read()).toEqual({ state: "reconnect" });
  });

  it("asks to link again once a permission is taken back", async () => {
    await link();
    google.failing.set("calendars", SCOPE_GONE);
    expect(await read()).toEqual({ state: "reconnect" });
  });

  it("is neither when Google cannot answer now", async () => {
    await link();
    google.failing.set("calendars", { status: 503 });
    expect((await ask()).status).toBe(503);
    google.failing.clear();
    expect(await read()).toMatchObject({ state: "on" });
  });
});

describe("who may read them", () => {
  it("is not an integration key, nor an MCP client", async () => {
    await link();
    await createVault(
      (await authorize(owner, { access: "write", vaults: "all" })).access_token,
      "筆記",
    );
    const { key } = await createIntegrationKey(owner, {
      name: "腳本",
      vaults: "all",
      abilities: ["read", "write"],
    });
    const mcp = await authorize(
      owner,
      { access: "write", vaults: "all" },
      await registerMcpClient(),
    );
    for (const bearer of [key, mcp.access_token]) {
      const response = await ask(bearer);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "forbidden" });
    }
    expect((await ask("no-token")).status).toBe(401);
    expect(google.to("/events")).toHaveLength(0);
  });
});

it("is one event in the log: how it went, how many, and nothing of what they are", async () => {
  await link();
  google.events.set(ME, [evening("a", { location: "車站" }), evening("b")]);
  const log = captureLog();
  await read();
  google.failing.set("calendars", { status: 503 });
  await ask();
  const events = await log.settled(2);
  expect(events).toMatchObject([
    { route: "events", method: "GET", status: 200, google: "ok", events: 2 },
    { route: "events", method: "GET", status: 503, google: "unavailable" },
  ]);
  expect(log.lines.join("\n")).not.toMatch(/晚餐|車站|假日|example|2026-12-27|calendars/);
});
