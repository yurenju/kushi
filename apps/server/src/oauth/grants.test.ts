// The grants a user has given, over the Worker's HTTP routes: refresh tokens
// rotate, and a refresh token used again after its successor was used (a
// stolen copy) ends the whole grant. The account page lists the clients and
// revokes them.
import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  APP,
  api,
  authorize,
  type Browser,
  browser,
  giveBack,
  grantIdOf,
  refresh,
  refreshed,
  routeFetchToWorker,
  signedInOwner,
} from "./testing.ts";
import { accounts } from "../auth/session.ts";
import { captureLog } from "../diagnostics/testing.ts";
import { registerMcpClient } from "../mcp/testing.ts";
import type { Tokens } from "./testing.ts";

let owner: Browser;

beforeAll(async () => {
  owner = await signedInOwner();
});

beforeEach(() => {
  routeFetchToWorker();
});

afterEach(() => {
  vi.useRealTimers();
});

const DAY = 24 * 60 * 60 * 1000;

/** Takes over the clock; the returned function moves it to `days` days from now. */
const clock = () => {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  return (days: number): void => {
    vi.setSystemTime(start + days * DAY);
  };
};

/** The provider's record of the grant of `tokens` in KV. */
const grantKey = (tokens: Tokens): string => {
  const [account, grant] = tokens.refresh_token.split(":");
  return `grant:${account}:${grant}`;
};

describe("refresh tokens", () => {
  test("rotate: each refresh gives a new refresh token and a working access token", async () => {
    const first = await authorize(owner, { access: "read", vaults: "all" });

    const second = await refreshed(APP, first.refresh_token);
    const third = await refreshed(APP, second.refresh_token);

    expect(third.refresh_token).not.toBe(second.refresh_token);
    expect((await api(third.access_token, "GET", "/api/vaults")).status).toBe(200);
  });

  test("a client that lost the answer may refresh again with the same token", async () => {
    const first = await authorize(owner, { access: "read", vaults: "all" });
    await refreshed(APP, first.refresh_token);

    const retried = await refreshed(APP, first.refresh_token);
    const next = await refreshed(APP, retried.refresh_token);

    expect((await api(next.access_token, "GET", "/api/vaults")).status).toBe(200);
  });

  test("an old refresh token used again ends the whole grant, new tokens included", async () => {
    const first = await authorize(owner, { access: "read", vaults: "all" });
    const second = await refreshed(APP, first.refresh_token);
    const third = await refreshed(APP, second.refresh_token);

    const stolen = await refresh(APP, first.refresh_token);

    expect(stolen.status).toBe(400);
    expect(await stolen.json()).toEqual(expect.objectContaining({ error: "invalid_grant" }));
    expect((await api(third.access_token, "GET", "/api/vaults")).status).toBe(401);
    expect((await refresh(APP, third.refresh_token)).status).toBe(400);
  });
});

describe("how long a grant lasts", () => {
  test("a grant in use goes on past 30 days", async () => {
    const at = clock();
    let tokens = await authorize(owner, { access: "read", vaults: "all" });

    for (const day of [29, 58, 87]) {
      at(day);
      tokens = await refreshed(APP, tokens.refresh_token);
    }

    expect((await api(tokens.access_token, "GET", "/api/vaults")).status).toBe(200);
  });

  test("one not refreshed for 30 days is over, also after it was extended", async () => {
    const at = clock();
    const unused = await authorize(owner, { access: "read", vaults: "all" });
    const first = await authorize(owner, { access: "read", vaults: "all" });
    at(20);
    const second = await refreshed(APP, first.refresh_token);

    at(30);
    expect((await refresh(APP, unused.refresh_token)).status).toBe(400);
    at(50);
    expect((await refresh(APP, second.refresh_token)).status).toBe(400);
  });

  test.each(["the app", "an MCP client"])(
    "%s has to sign in again after 180 days, however much it is used",
    async (who) => {
      const client = who === "the app" ? APP : await registerMcpClient();
      const at = clock();
      let tokens = await authorize(owner, { access: "read", vaults: "all" }, client);
      for (const day of [25, 50, 75, 100, 125, 150, 175, 179]) {
        at(day);
        tokens = await refreshed(client, tokens.refresh_token);
      }
      // Half an hour before the end: not even the access token outlives it.
      at(180 - 0.5 / 24);
      tokens = await refreshed(client, tokens.refresh_token);
      expect((await api(tokens.access_token, "GET", "/api/vaults")).status).toBe(200);

      at(180 + 0.1 / 24);

      expect((await api(tokens.access_token, "GET", "/api/vaults")).status).toBe(401);
      const refused = await refresh(client, tokens.refresh_token);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual(expect.objectContaining({ error: "invalid_grant" }));
    },
  );

  describe("one given before the server kept when it began", () => {
    /** Leaves the grant of `tokens` as such a server left it. */
    const fromBefore = (tokens: Tokens) =>
      runInDurableObject(accounts(env), (_instance, state) => {
        state.storage.sql.exec(
          "UPDATE grants SET started_at = NULL, expires_at = NULL WHERE id = ?",
          grantIdOf(tokens),
        );
      });

    test("is extended without signing in again, for 180 days since it was given", async () => {
      const at = clock();
      let tokens = await authorize(owner, { access: "read", vaults: "all" });
      await fromBefore(tokens);

      for (const day of [20, 45, 70, 95, 120, 145, 170]) {
        at(day);
        tokens = await refreshed(APP, tokens.refresh_token);
      }

      at(180);
      expect((await refresh(APP, tokens.refresh_token)).status).toBe(400);
    });

    test("counts from its next refresh when it does not say when it was given", async () => {
      const at = clock();
      let tokens = await authorize(owner, { access: "read", vaults: "all" });
      await fromBefore(tokens);
      const stored = await env.OAUTH_KV.get<Record<string, unknown>>(grantKey(tokens), "json");
      await env.OAUTH_KV.put(grantKey(tokens), JSON.stringify({ ...stored, createdAt: undefined }));

      for (const day of [20, 45, 70, 95, 120, 145, 170, 195]) {
        at(day);
        tokens = await refreshed(APP, tokens.refresh_token);
      }

      at(200);
      expect((await refresh(APP, tokens.refresh_token)).status).toBe(400);
      // The account page of the tests after this one cannot list such a grant.
      await env.OAUTH_KV.delete(grantKey(tokens));
    });
  });
});

describe("the Diagnostic Log says why a grant ended", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each([
    [
      "revoked",
      (tokens: Tokens) => owner.send(`/auth/grants/${grantIdOf(tokens)}`, { method: "DELETE" }),
    ],
    ["signedOut", (tokens: Tokens) => giveBack(APP, tokens.refresh_token)],
  ] as const)("%s, once, as part of the request that ended it", async (reason, end) => {
    const tokens = await authorize(owner, { access: "read", vaults: "all" });
    const log = captureLog();

    expect((await end(tokens)).status).toBe(200);

    const [request] = await log.settled(1);
    expect(log.grantsEnded()).toMatchObject([
      { source: "server", reason, grant: grantIdOf(tokens), operation: request?.operation },
    ]);
    expect(log.lines.join("\n")).not.toContain(tokens.refresh_token);
  });

  test("reused, when a retired refresh token came again", async () => {
    const first = await authorize(owner, { access: "read", vaults: "all" });
    const second = await refreshed(APP, first.refresh_token);
    await refreshed(APP, second.refresh_token);
    const log = captureLog();

    await refresh(APP, first.refresh_token);

    expect(await log.settled(1)).toMatchObject([{ status: 400, refused: "grant_not_found" }]);
    expect(log.grantsEnded()).toMatchObject([{ reason: "reused", grant: grantIdOf(first) }]);
  });

  test("nothing for a grant that had expired already, whatever token of it comes", async () => {
    const at = clock();
    const given = await authorize(owner, { access: "read", vaults: "all" });
    const first = await authorize(owner, { access: "read", vaults: "all" });
    const second = await refreshed(APP, first.refresh_token);
    await refreshed(APP, second.refresh_token);
    at(31);
    const log = captureLog();

    await refresh(APP, first.refresh_token);
    await giveBack(APP, given.refresh_token);

    expect(await log.settled(2)).toMatchObject([
      { status: 400, refused: "refresh_token_expired" },
      { status: 200 },
    ]);
    expect(log.grantsEnded()).toEqual([]);
  });

  test("nothing, when nothing ended", async () => {
    const tokens = await authorize(owner, { access: "read", vaults: "all" });
    const log = captureLog();

    await refreshed(APP, tokens.refresh_token);
    await owner.send("/auth/grants/no-such-grant", { method: "DELETE" });
    await giveBack(APP, `${tokens.refresh_token}x`);

    await log.settled(3);
    expect(log.grantsEnded()).toEqual([]);
  });
});

describe("a client that gives its refresh token back (signing out)", () => {
  test("ends its grant at once, and the account page no longer lists it", async () => {
    const first = await authorize(owner, { access: "write", vaults: "all" });
    const tokens = await refreshed(APP, first.refresh_token);

    expect((await giveBack(APP, tokens.refresh_token)).status).toBe(200);

    expect((await api(tokens.access_token, "GET", "/api/vaults")).status).toBe(401);
    expect((await refresh(APP, tokens.refresh_token)).status).toBe(400);
    expect(await (await owner.get("/account")).text()).not.toContain(grantIdOf(tokens));
  });

  test("leaves the account's other grants alone", async () => {
    const here = await authorize(owner, { access: "write", vaults: "all" });
    const elsewhere = await authorize(owner, { access: "write", vaults: "all" });

    await giveBack(APP, here.refresh_token);

    expect((await api(elsewhere.access_token, "GET", "/api/vaults")).status).toBe(200);
  });

  test("ends nothing when the token is not one the server gave", async () => {
    const tokens = await authorize(owner, { access: "write", vaults: "all" });
    const [account, grant] = tokens.refresh_token.split(":");

    expect((await giveBack(APP, `${account}:${grant}:guess`)).status).toBe(200);

    expect((await api(tokens.access_token, "GET", "/api/vaults")).status).toBe(200);
  });
});

describe("the account page", () => {
  test("lists each authorized client, by name, with when it was last used", async () => {
    await authorize(owner, { access: "write", vaults: "all" }, APP);
    const agent = await registerMcpClient("Some agent");
    const granted = await authorize(owner, { access: "read", vaults: "all" }, agent);

    const html = await (await owner.get("/account")).text();

    const item = new RegExp(`<li data-grant-id="${grantIdOf(granted)}">[\\s\\S]*?</li>`).exec(
      html,
    )?.[0];
    expect(item).toContain("Some agent");
    expect(item).toContain("唯讀");
    expect(item).toMatch(/上次使用 <time datetime="[^"]+">/);
    expect(html).toMatch(/<div class="grant-name">Kushi<\/div>/);
  });

  test("revoking a client stops its tokens at once and takes it off the list", async () => {
    const agent = await registerMcpClient();
    const tokens = await authorize(owner, { access: "read", vaults: "all" }, agent);
    const id = grantIdOf(tokens);

    const revoked = await owner.send(`/auth/grants/${id}`, { method: "DELETE" });

    expect(revoked.status).toBe(200);
    expect((await api(tokens.access_token, "GET", "/api/vaults")).status).toBe(401);
    expect((await refresh(agent, tokens.refresh_token)).status).toBe(400);
    expect(await (await owner.get("/account")).text()).not.toContain(id);
  });

  test("only the signed-in account revokes, and only its own grants", async () => {
    const agent = await registerMcpClient();
    const tokens = await authorize(owner, { access: "read", vaults: "all" }, agent);
    const id = grantIdOf(tokens);

    expect((await browser().send(`/auth/grants/${id}`, { method: "DELETE" })).status).toBe(401);
    expect((await owner.send("/auth/grants/no-such-grant", { method: "DELETE" })).status).toBe(404);
    expect((await api(tokens.access_token, "GET", "/api/vaults")).status).toBe(200);
  });
});
