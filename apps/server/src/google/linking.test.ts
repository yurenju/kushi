import { createExecutionContext } from "cloudflare:test";
import { env, exports as worker } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { panic } from "@kushi/core/lib/result/index.ts";
import { accounts } from "../auth/session.ts";
import { captureLog } from "../diagnostics/testing.ts";
import handler from "../index.ts";
import { type Browser, browser, ORIGIN, signedInOwner } from "../oauth/testing.ts";
import {
  addressIn,
  API_OFF,
  CLIENT_WRONG,
  type FakeGoogle,
  fakeGoogle,
  INVALID_GRANT,
  QUOTA,
} from "./testing.ts";

// One account for the file: storage is per file, and the setup code works once.
let owner: Browser;
let google: FakeGoogle;
beforeAll(async () => {
  owner = await signedInOwner();
});
beforeEach(async () => {
  google = fakeGoogle();
  await owner.send("/auth/google", { method: "DELETE" });
  google.calls.length = 0;
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});

const begin = async (path = "/auth/google/connect"): Promise<URL> =>
  addressIn(await owner.postJson(path));
/** Comes back from Google as `query` says; gives the address the browser is sent to. */
const back = async (query: Record<string, string>, user = owner): Promise<string> => {
  const answer = await user.get(`/auth/google/callback?${new URLSearchParams(query).toString()}`);
  expect(answer.status).toBe(303);
  return (answer.headers.get("Location") ?? "").replace(ORIGIN, "").replace("#google-calendar", "");
};
const stateOf = (address: URL): string => address.searchParams.get("state") ?? "";
const link = async (): Promise<string> => back({ state: stateOf(await begin()), code: "a-code" });
const account = async (path = "/account"): Promise<string> => (await owner.get(path)).text();
/** The calendars on the account page, those ticked with a ✓. */
const listed = (html: string): string[] =>
  [...html.matchAll(/<input type="checkbox" name="calendar"([^>]*)>.*?<span>(.*?)<\/span>/gs)].map(
    ([, attributes = "", name = ""]) => (attributes.includes("checked") ? `✓ ${name}` : name),
  );
const choose = (calendar: string, shown: boolean): Promise<Response> =>
  owner.postJson("/auth/google/calendars", { calendar, shown });
/** What the server keeps, for the tests of what must be gone. */
const kept = async () => {
  const ownerId = await owner.get("/account");
  const id = atob(/data-user-id="([^"]+)"/.exec(await ownerId.text())?.[1] ?? "");
  return accounts(env).googleLink(id);
};
/** As if the hour of an access token were over. */
const laterThanAccess = (): void => {
  vi.useFakeTimers({ now: Date.now() + 2 * 60 * 60 * 1000, toFake: ["Date"] });
};

describe("a server without a Google client", () => {
  it("says how to set it up, and links nothing", async () => {
    const unset = { ...env, GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" };
    const cookie = owner.cookie();
    const ask = (path: string, method = "GET") =>
      handler.fetch(
        new Request(`${ORIGIN}${path}`, { method, headers: { Cookie: cookie, Origin: ORIGIN } }),
        unset,
        createExecutionContext(),
      );
    const page = await (await ask("/account")).text();
    expect(page).toContain("scripts/deploy-kushi.sh google-calendar");
    expect(page).toContain("Passkey");
    expect((await ask("/auth/google/connect", "POST")).status).toBe(409);
    expect(page).not.toContain("data-google-disconnect>");
    // One linked before can still be let go of.
    await link();
    expect(await (await ask("/account")).text()).toContain("data-google-disconnect>");
  });
});

describe("starting to link", () => {
  it("sends the person to Google for two scopes that only read, and a refresh token", async () => {
    const address = await begin();
    expect(address.origin + address.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const { state, code_challenge, ...rest } = Object.fromEntries(address.searchParams);
    expect(state).toMatch(/^[\w-]{20,}$/);
    expect(code_challenge).toMatch(/^[\w-]{43}$/);
    expect(rest).toEqual({
      client_id: "test-client.apps.googleusercontent.com",
      redirect_uri: "https://kushi.test/auth/google/callback",
      response_type: "code",
      scope:
        "https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.readonly",
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent",
      hl: "zh-TW",
    });
  });

  it("needs a signed-in account, and a request from the server's own page", async () => {
    expect((await browser().postJson("/auth/google/connect")).status).toBe(401);
    const elsewhere = await worker.default.fetch(`${ORIGIN}/auth/google/connect`, {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect(elsewhere.status).toBe(403);
  });
});

describe("coming back from Google", () => {
  it("links the account and ticks the calendars Google Calendar shows", async () => {
    expect(await link()).toBe("/account");
    const exchanged = google.to("/token")[0]?.fields;
    expect(exchanged?.get("code")).toBe("a-code");
    expect(exchanged?.get("code_verifier")).toMatch(/^[\w-]{43,}$/);
    expect(exchanged?.get("client_secret")).toBe("test-client-secret");
    const page = await account();
    expect(page).toContain("me@example.com");
    expect(listed(page)).toEqual(["✓ me@example.com", "家人", "✓ 假日"]);
  });

  it("keeps the language the app asked the pages to be in", async () => {
    const address = await begin("/auth/google/connect?ui_locales=ja");
    expect(await back({ state: stateOf(address), code: "a-code" })).toBe("/account?ui_locales=ja");
  });

  it("refuses a state that is unknown, used or too old, and asks Google nothing", async () => {
    expect(await back({ state: "made-up", code: "a-code" })).toBe("/account?google=expired");
    expect(await back({ code: "a-code" })).toBe("/account?google=expired");
    const state = stateOf(await begin());
    vi.useFakeTimers({ now: Date.now() + 11 * 60 * 1000, toFake: ["Date"] });
    expect(await back({ state, code: "a-code" })).toBe("/account?google=expired");
    vi.useRealTimers();
    expect(google.to("/token")).toHaveLength(0);

    const used = stateOf(await begin());
    await back({ state: used, code: "a-code" });
    expect(await back({ state: used, code: "a-code" })).toBe("/account?google=expired");
    expect(google.to("/token")).toHaveLength(1);
  });

  it("refuses the state of another account", async () => {
    const state = stateOf(await begin());
    expect(await accounts(env).takeGoogleState(state, "another-account")).toBeUndefined();
  });

  it("sends someone signed out to sign in", async () => {
    const state = stateOf(await begin());
    expect(await back({ state, code: "a-code" }, browser())).toBe("/login");
    expect(google.to("/token")).toHaveLength(0);
  });

  it("changes nothing when the person cancels", async () => {
    const state = stateOf(await begin());
    expect(await back({ state, error: "access_denied" })).toBe("/account?google=cancelled");
    expect(await kept()).toBeUndefined();
    expect(await account("/account?google=cancelled")).toContain("在 Google 按了取消");
  });

  it("does not link with a scope missing, and gives back what it was given", async () => {
    google.scope = "https://www.googleapis.com/auth/calendar.events.readonly";
    expect(await link()).toBe("/account?google=scopes");
    expect(await kept()).toBeUndefined();
    expect(google.to("/revoke")[0]?.fields.get("token")).toBe("refresh-secret-1");
  });

  it("leaves a link that works alone when a scope is missing the next time", async () => {
    await link();
    google.scope = "https://www.googleapis.com/auth/calendar.events.readonly";
    expect(await link()).toBe("/account?google=scopes");
    // Revoking what it was given would end the older one too: Google has one per person and client.
    expect(google.to("/revoke")).toHaveLength(0);
    expect((await kept())?.refreshToken).toBe("refresh-secret-1");
  });

  it.each([
    ["the client's secret is wrong", "token", CLIENT_WRONG, "client"],
    ["Google cannot be reached", "token", "unreachable" as const, "failed"],
    ["the code is not taken", "token", INVALID_GRANT, "failed"],
    ["the Calendar API is not enabled", "calendars", API_OFF, "api"],
    ["the calendars cannot be read", "calendars", { status: 500 }, "failed"],
  ])("says so when %s, and links nothing", async (_, part, failure, notice) => {
    google.failing.set(part, failure);
    expect(await link()).toBe(`/account?google=${notice}`);
    expect(await kept()).toBeUndefined();
  });
});

describe("the calendars to show", () => {
  it("keeps each choice at once", async () => {
    await link();
    expect((await choose("family@group.example", true)).status).toBe(200);
    expect((await choose("me@example.com", false)).status).toBe(200);
    expect(listed(await account())).toEqual(["me@example.com", "✓ 家人", "✓ 假日"]);
  });

  it("refuses a choice that is none, or for an account that is not linked", async () => {
    expect((await choose("me@example.com", true)).status).toBe(409);
    await link();
    expect((await owner.postJson("/auth/google/calendars", { calendar: 3 })).status).toBe(400);
    expect((await choose("x".repeat(2000), true)).status).toBe(400);
  });

  it("lists them all, however many pages Google gives them in", async () => {
    google.pageSize = 1;
    await link();
    expect(listed(await account())).toHaveLength(3);
  });

  it("writes their names as text, and only a real colour", async () => {
    google.calendars = [
      { id: "me@example.com", summary: "<b>我</b>", backgroundColor: '"><script>', primary: true },
    ];
    await link();
    const page = await account();
    expect(page).toContain("&lt;b&gt;我&lt;/b&gt;");
    expect(page).not.toContain('"><script>');
  });

  it("does not keep the rest of the page waiting for Google", async () => {
    await link();
    google.whenListed = () => new Promise(() => {});
    expect(await account()).toContain("現在讀不到");
  });

  it("stays linked when they cannot be read for now", async () => {
    await link();
    google.failing.set("calendars", QUOTA);
    const page = await account();
    expect(page).toContain("me@example.com");
    expect(page).toContain("現在讀不到");
    google.failing.clear();
    expect(listed(await account())).toHaveLength(3);
  });
});

describe("the access token", () => {
  it("is used until its hour is over, then renewed", async () => {
    await link();
    await account();
    expect(google.to("/token")).toHaveLength(1);
    laterThanAccess();
    await owner.get("/account");
    // The session is still good for days.
    expect(google.to("/token")).toHaveLength(2);
    expect(google.to("/token")[1]?.fields.get("refresh_token")).toBe("refresh-secret-1");
  });

  it("is renewed once when Google stops taking it early", async () => {
    await link();
    google.stale.add("access-1");
    expect(listed(await account())).toHaveLength(3);
    expect(google.to("/token")).toHaveLength(2);
  });

  it("does not end the link when it cannot be renewed for now", async () => {
    await link();
    laterThanAccess();
    for (const failure of ["unreachable", { status: 500 }, { status: 429 }] as const) {
      google.failing.set("token", failure);
      expect(await account()).toContain("現在讀不到");
    }
    google.failing.clear();
    expect(listed(await account())).toHaveLength(3);
  });
});

describe("linking again", () => {
  const lose = async (): Promise<void> => {
    google.stale.add("access-1");
    google.failing.set("token", INVALID_GRANT);
    expect(await account()).toContain("重新連結");
    google.failing.clear();
  };

  it("is needed once Google no longer takes the authorization, and keeps the choices", async () => {
    await link();
    await choose("family@group.example", true);
    await choose("holidays@group.example", false);
    await lose();
    // Google said no for good: it is not asked again.
    const asked = google.calls.length;
    expect(listed(await account())).toEqual([]);
    expect(google.calls).toHaveLength(asked);
    await link();
    expect(listed(await account())).toEqual(["✓ me@example.com", "✓ 家人", "假日"]);
  });

  it("to another Google account starts over, and lets go of the first", async () => {
    await link();
    await choose("family@group.example", true);
    google.calendars = [
      { id: "other@example.com", summary: "other@example.com", primary: true, selected: true },
      { id: "family@group.example", summary: "Family" },
    ];
    await link();
    expect(listed(await account())).toEqual(["✓ other@example.com", "Family"]);
    expect(google.to("/revoke").map(({ fields }) => fields.get("token"))).toEqual([
      "refresh-secret-1",
    ]);
  });

  it("is needed after the server has another client, and works the first time", async () => {
    await link();
    await choose("family@group.example", true);
    const id = atob(/data-user-id="([^"]+)"/.exec(await account())?.[1] ?? "");
    const before = (await kept()) ?? panic("Not linked.");
    // As if it had been linked with the client before.
    await accounts(env).saveGoogleLink(
      id,
      {
        ...before,
        clientId: "old-client",
        access: { token: "access-1", expiresAt: Date.now() + 1_000_000 },
      },
      [],
      before.refreshToken,
    );
    expect(await account()).toContain("重新連結");
    await link();
    expect(listed(await account())).toEqual(["✓ me@example.com", "✓ 家人", "✓ 假日"]);
  });

  it("does not undo an unlinking that came while Google was answering", async () => {
    await link();
    const state = stateOf(await begin());
    google.whenListed = () => {
      google.whenListed = undefined;
      return owner.send("/auth/google", { method: "DELETE" });
    };
    expect(await back({ state, code: "a-code" })).toBe("/account?google=expired");
    expect(await kept()).toBeUndefined();
  });
});

describe("unlinking", () => {
  const unlink = (): Promise<Response> => owner.send("/auth/google", { method: "DELETE" });

  it("has Google forget the authorization, and keeps nothing", async () => {
    await link();
    const answer = await unlink();
    expect(await answer.json()).toEqual({ revoked: true });
    expect(google.to("/revoke")[0]?.fields.get("token")).toBe("refresh-secret-1");
    expect(await kept()).toBeUndefined();
    expect(await account()).toContain("連結 Google Calendar");
    // The choices went too: linking again ticks what Google shows.
    await link();
    expect(listed(await account())).toEqual(["✓ me@example.com", "家人", "✓ 假日"]);
  });

  it("deletes all the same when Google cannot be told, and says so", async () => {
    await link();
    google.failing.set("revoke", "unreachable");
    expect(await (await unlink()).json()).toEqual({ revoked: false });
    expect(await kept()).toBeUndefined();
    expect(await account("/account?google=disconnected-here")).toContain("myaccount.google.com");
  });

  it("counts an authorization Google has forgotten already as revoked", async () => {
    await link();
    google.failing.set("revoke", { status: 400, body: { error: "invalid_token" } });
    expect(await (await unlink()).json()).toEqual({ revoked: true });
  });
});

it("never gives the tokens or the secret to the browser or the log", async () => {
  const log = captureLog();
  const answers: string[] = [];
  answers.push(await link(), await account());
  answers.push(await (await choose("family@group.example", true)).text());
  google.failing.set("token", INVALID_GRANT);
  google.stale.add("access-1");
  answers.push(await account());
  answers.push(await (await owner.get("/auth/account")).text());
  answers.push(await (await owner.send("/auth/google", { method: "DELETE" })).text());
  await log.settled(1);
  for (const text of answers)
    expect(text).not.toMatch(/refresh-secret|access-1|test-client-secret/);
  expect(log.lines.join("\n")).not.toMatch(
    /refresh-secret|access-1|test-client|a-code|example|家人|假日/,
  );
});
