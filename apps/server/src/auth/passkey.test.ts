// Passkeys over the Worker's HTTP routes: setting up the owner, recovery,
// signing in, and the account. The passkeys are software keys made here
// with ./testing.ts; the server has no test-only path.
import { exports as worker, env } from "cloudflare:workers";
import { reset, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, test } from "vitest";
import { softwarePasskey, type Claim, type KeyAlgorithm, type SoftwarePasskey } from "./testing.ts";

const ORIGIN = "https://kushi.test";

// The codes vitest.config.ts gives the Worker as its secrets.
const SETUP_CODE = env.SETUP_CODE ?? "";
const RECOVERY_CODE = env.RECOVERY_CODE ?? "";

// One account directory per server, so each test starts from a server no
// one has set up.
beforeEach(async () => {
  await reset();
});

const accountsObject = () => env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts"));

/** A browser on the server's own origin: it keeps the session cookie. */
const browser = () => {
  let cookie = "";
  const send = async (method: string, path: string, body?: unknown): Promise<Response> => {
    const response = await worker.default.fetch(`${ORIGIN}${path}`, {
      method,
      redirect: "manual",
      headers: {
        Origin: ORIGIN,
        "Accept-Language": "zh-TW",
        ...(cookie === "" ? {} : { Cookie: cookie }),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const setCookie = response.headers.get("Set-Cookie");
    if (setCookie !== null) cookie = setCookie.split(";")[0] ?? "";
    return response;
  };
  return {
    get: (path: string) => send("GET", path),
    post: (path: string, body?: unknown) => send("POST", path, body),
    /** A POST whose body comes as the test writes it. */
    postSlowly: (path: string, body: ReadableStream<Uint8Array>) =>
      worker.default.fetch(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { Origin: ORIGIN, Cookie: cookie, "Content-Type": "application/json" },
        body,
      }),
    delete: (path: string) => send("DELETE", path),
  };
};
type Browser = ReturnType<typeof browser>;

const json = async <T>(response: Response): Promise<T> => {
  if (response.status !== 200) expect(await response.text()).toBe("a 200 response");
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the test states the shape it expects; the assertions that follow check it
  return (await response.json()) as T;
};

type CreationOptions = Parameters<SoftwarePasskey["create"]>[0];
type RequestOptions = Parameters<SoftwarePasskey["get"]>[0];
type AccountView = {
  id: string;
  name: string;
  passkeys: { id: string; algorithm: number; weak: boolean }[];
};

/** Registers `passkey` with a registration code, the way /setup#<code> does. */
const registerWithCode = async (b: Browser, code: string, passkey: SoftwarePasskey) => {
  const options = await b.post("/auth/register/options", { code });
  if (options.status !== 200) return options;
  const { options: creation } = await json<{ options: CreationOptions }>(options);
  return b.post("/auth/register/verify", {
    code,
    response: await passkey.create(creation, ORIGIN),
  });
};

const signIn = async (b: Browser, passkey: SoftwarePasskey) => {
  const options = await json<RequestOptions>(await b.post("/auth/login/options"));
  return b.post("/auth/login/verify", { response: await passkey.get(options, ORIGIN) });
};

/** A server whose owner has set up `passkey`; returns the owner's browser. */
const setUpOwner = async (passkey: SoftwarePasskey): Promise<Browser> => {
  const owner = browser();
  expect((await registerWithCode(owner, SETUP_CODE, passkey)).status).toBe(200);
  return owner;
};

/** Adds `passkey` to the account `b` is signed in to. */
const addPasskey = async (b: Browser, passkey: SoftwarePasskey): Promise<void> => {
  const options = await json<CreationOptions>(await b.post("/auth/passkeys/options"));
  const response = await passkey.create(options, ORIGIN);
  expect((await b.post("/auth/passkeys/verify", { response })).status).toBe(200);
};

const signedInWith = async (passkey: SoftwarePasskey): Promise<Browser> => {
  const b = browser();
  expect((await signIn(b, passkey)).status).toBe(200);
  return b;
};

const isSignedIn = async (b: Browser): Promise<boolean> => {
  const { status } = await b.get("/auth/account");
  return status === 200;
};

describe("setting up the owner", () => {
  test("offers the algorithms strongest first, and asks for a discoverable passkey", async () => {
    const response = await browser().post("/auth/register/options", { code: SETUP_CODE });

    const { options } = await json<{ options: CreationOptions }>(response);
    expect(options.pubKeyCredParams.map((param) => param.alg)).toEqual([
      -49, -48, -36, -35, -257, -7, -8,
    ]);
    expect(options.authenticatorSelection?.residentKey).toBe("required");
    expect(options.rp.id).toBe("kushi.test");
  });
});

describe("registration codes", () => {
  test("the setup code sets up the owner and signs in", async () => {
    const owner = await setUpOwner(await softwarePasskey(-7));

    const account = await json<AccountView>(await owner.get("/auth/account"));
    expect(account.name).toBe("owner");
    expect(account.passkeys).toHaveLength(1);
  });

  test("the setup code works once", async () => {
    await setUpOwner(await softwarePasskey(-7));

    const again = await browser().post("/auth/register/options", { code: SETUP_CODE });

    expect(again.status).toBe(403);
  });

  test("without a code, or with a wrong one, nothing registers", async () => {
    const b = browser();
    expect((await b.post("/auth/register/options", {})).status).toBe(403);
    expect((await b.post("/auth/register/options", { code: "guess" })).status).toBe(403);
  });

  test("a code must be the one the registration started with", async () => {
    const b = browser();
    const { options } = await json<{ options: CreationOptions }>(
      await b.post("/auth/register/options", { code: SETUP_CODE }),
    );
    const response = await (await softwarePasskey(-7)).create(options, ORIGIN);

    const verified = await b.post("/auth/register/verify", { code: "guess", response });

    expect(verified.status).toBe(400);
  });

  test("the recovery code adds a passkey to the owner's account, once", async () => {
    const lost = await softwarePasskey(-7);
    await setUpOwner(lost);
    const replacement = await softwarePasskey(-35);
    const rescuer = browser();

    expect((await registerWithCode(rescuer, RECOVERY_CODE, replacement)).status).toBe(200);

    const account = await json<AccountView>(await rescuer.get("/auth/account"));
    expect(account.name).toBe("owner");
    expect(account.passkeys.map((passkey) => passkey.id)).toEqual([lost.id(), replacement.id()]);
    const again = await registerWithCode(browser(), RECOVERY_CODE, await softwarePasskey(-7));
    expect(again.status).toBe(403);
  });

  test("the recovery code does nothing before there is an owner", async () => {
    const response = await browser().post("/auth/register/options", { code: RECOVERY_CODE });

    expect(response.status).toBe(403);
  });
});

const ALGORITHMS: { alg: KeyAlgorithm; name: string; weak: boolean }[] = [
  { alg: -49, name: "ML-DSA-65", weak: false },
  { alg: -48, name: "ML-DSA-44", weak: false },
  { alg: -36, name: "ES512", weak: false },
  { alg: -35, name: "ES384", weak: false },
  { alg: -257, name: "RS256", weak: false },
  { alg: -7, name: "ES256", weak: true },
  { alg: -8, name: "EdDSA", weak: true },
];

describe("signing in", () => {
  test.each(ALGORITHMS)("with a $name passkey", async ({ alg, weak }) => {
    const passkey = await softwarePasskey(alg);
    await setUpOwner(passkey);
    const b = browser();

    expect((await signIn(b, passkey)).status).toBe(200);

    const account = await json<AccountView>(await b.get("/auth/account"));
    expect(account.passkeys).toEqual([
      expect.objectContaining({ id: passkey.id(), algorithm: alg, weak }),
    ]);
  });

  test("a passkey the server does not know gets a 404", async () => {
    await setUpOwner(await softwarePasskey(-7));
    const stranger = await softwarePasskey(-7);
    await stranger.create(
      {
        rp: { id: "kushi.test", name: "Kushi" },
        user: { id: "c29tZW9uZQ", name: "someone", displayName: "" },
        challenge: "AAAA",
        pubKeyCredParams: [],
      },
      ORIGIN,
    );

    expect((await signIn(browser(), stranger)).status).toBe(404);
  });

  test("a signature over another challenge does not sign in", async () => {
    const passkey = await softwarePasskey(-7);
    await setUpOwner(passkey);
    const b = browser();
    const response = await passkey.get({ challenge: "bm90LWZyb20tdGhlLXNlcnZlcg" }, ORIGIN);

    expect((await b.post("/auth/login/verify", { response })).status).toBe(400);
    expect((await b.get("/auth/account")).status).toBe(401);
  });

  test("a challenge answers once", async () => {
    const passkey = await softwarePasskey(-7);
    await setUpOwner(passkey);
    const b = browser();
    const options = await json<RequestOptions>(await b.post("/auth/login/options"));
    const response = await passkey.get(options, ORIGIN);
    expect((await b.post("/auth/login/verify", { response })).status).toBe(200);

    const replayed = await browser().post("/auth/login/verify", { response });

    expect(replayed.status).toBe(400);
  });

  test("signing out ends the session", async () => {
    const owner = await setUpOwner(await softwarePasskey(-7));

    await owner.post("/auth/logout");

    expect((await owner.get("/auth/account")).status).toBe(401);
  });

  test("requests from another origin are refused", async () => {
    const response = await worker.default.fetch(`${ORIGIN}/auth/login/options`, {
      method: "POST",
      headers: { Origin: "https://elsewhere.test" },
    });

    expect(response.status).toBe(403);
  });
});

describe("refused passkeys", () => {
  const REFUSED: { name: string; key: KeyAlgorithm; claim: Claim }[] = [
    { name: "RS1", key: -257, claim: { alg: -65535 } },
    { name: "ES256K", key: -7, claim: { alg: -47, crv: 8 } },
    { name: "ES256 on a P-384 key", key: -35, claim: { alg: -7 } },
    { name: "ES384 on a P-256 key", key: -7, claim: { alg: -35 } },
    { name: "ES512 on an Ed25519 key", key: -8, claim: { alg: -36 } },
    { name: "RS256 on an elliptic-curve key", key: -7, claim: { alg: -257 } },
    { name: "ML-DSA-65 on an RSA key", key: -257, claim: { alg: -49 } },
  ];

  test.each(REFUSED)("$name", async ({ key, claim }) => {
    const b = browser();

    const response = await registerWithCode(b, SETUP_CODE, await softwarePasskey(key, claim));

    expect(response.status).toBe(400);
    // The code still works: a refused passkey does not use it up.
    expect((await b.post("/auth/register/options", { code: SETUP_CODE })).status).toBe(200);
  });
});

describe("the account", () => {
  test("is only for a signed-in browser", async () => {
    expect((await browser().get("/auth/account")).status).toBe(401);
  });

  test("can be renamed, to a name of 1 to 64 characters", async () => {
    const owner = await setUpOwner(await softwarePasskey(-7));

    expect((await owner.post("/auth/account/name", { name: "  Yuren " })).status).toBe(200);
    expect((await owner.post("/auth/account/name", { name: " " })).status).toBe(400);
    expect((await owner.post("/auth/account/name", { name: "x".repeat(65) })).status).toBe(400);

    expect((await json<AccountView>(await owner.get("/auth/account"))).name).toBe("Yuren");
  });

  test("adds another passkey, which then signs in", async () => {
    const owner = await setUpOwner(await softwarePasskey(-7));
    const second = await softwarePasskey(-49);
    const options = await json<CreationOptions>(await owner.post("/auth/passkeys/options"));
    expect(options.excludeCredentials).toHaveLength(1);

    const added = await owner.post("/auth/passkeys/verify", {
      response: await second.create(options, ORIGIN),
    });

    expect(added.status).toBe(200);
    expect((await signIn(browser(), second)).status).toBe(200);
  });

  test("revokes a passkey, which then no longer signs in, but never the last one", async () => {
    const first = await softwarePasskey(-7);
    const second = await softwarePasskey(-35);
    await addPasskey(await setUpOwner(first), second);
    const owner = await signedInWith(second);

    expect((await owner.delete(`/auth/passkeys/${first.id()}`)).status).toBe(200);

    expect((await signIn(browser(), first)).status).toBe(404);
    expect((await owner.delete(`/auth/passkeys/${second.id()}`)).status).toBe(409);
    expect((await signIn(browser(), second)).status).toBe(200);
  });
});

describe("browsers already signed in", () => {
  test("are signed out when the passkey they signed in with is revoked, and no others", async () => {
    const lost = await softwarePasskey(-7);
    const registeredWithIt = await setUpOwner(lost);
    const kept = await softwarePasskey(-35);
    await addPasskey(registeredWithIt, kept);
    const signedInWithIt = await signedInWith(lost);
    const owner = await signedInWith(kept);
    const elsewhere = await signedInWith(kept);

    expect((await owner.delete(`/auth/passkeys/${lost.id()}`)).status).toBe(200);

    expect(await isSignedIn(registeredWithIt)).toBe(false);
    expect(await isSignedIn(signedInWithIt)).toBe(false);
    expect(await isSignedIn(owner)).toBe(true);
    expect(await isSignedIn(elsewhere)).toBe(true);
  });

  test("are signed out by revoking the passkey they themselves signed in with", async () => {
    const passkey = await softwarePasskey(-7);
    const owner = await setUpOwner(passkey);
    await addPasskey(owner, await softwarePasskey(-35));

    expect((await owner.delete(`/auth/passkeys/${passkey.id()}`)).status).toBe(200);

    expect(await isSignedIn(owner)).toBe(false);
  });

  test("stay signed in when a passkey cannot be revoked", async () => {
    const only = await softwarePasskey(-7);
    const owner = await setUpOwner(only);

    expect((await owner.delete(`/auth/passkeys/${only.id()}`)).status).toBe(409);

    expect(await isSignedIn(owner)).toBe(true);
  });

  test("are signed out by any revoking when they signed in before the server kept which passkey it was", async () => {
    const first = await softwarePasskey(-7);
    const before = await setUpOwner(first);
    const second = await softwarePasskey(-35);
    await addPasskey(before, second);
    await runInDurableObject(accountsObject(), (_accounts, state) =>
      state.storage.sql.exec("UPDATE sessions SET passkey_id = NULL"),
    );
    const owner = await signedInWith(first);

    expect((await owner.delete(`/auth/passkeys/${second.id()}`)).status).toBe(200);

    expect(await isSignedIn(before)).toBe(false);
    expect(await isSignedIn(owner)).toBe(true);
  });

  test("are all signed out by the recovery code, but for the one that used it", async () => {
    const lost = await softwarePasskey(-7);
    const owner = await setUpOwner(lost);
    const elsewhere = await signedInWith(lost);
    const rescuer = browser();

    const recovered = await registerWithCode(rescuer, RECOVERY_CODE, await softwarePasskey(-35));

    expect(recovered.status).toBe(200);
    expect(await isSignedIn(owner)).toBe(false);
    expect(await isSignedIn(elsewhere)).toBe(false);
    expect(await isSignedIn(rescuer)).toBe(true);
  });

  test("cannot finish adding a passkey once signed out, though they had begun to", async () => {
    const lost = await softwarePasskey(-7);
    const thief = await setUpOwner(lost);
    const kept = await softwarePasskey(-35);
    await addPasskey(thief, kept);
    const owner = await signedInWith(kept);
    const options = await json<CreationOptions>(await thief.post("/auth/passkeys/options"));
    const response = await (await softwarePasskey(-8)).create(options, ORIGIN);
    const body = new TransformStream<Uint8Array, Uint8Array>();
    const adding = thief.postSlowly("/auth/passkeys/verify", body.readable);
    const writer = body.writable.getWriter();
    await writer.write(new TextEncoder().encode(" "));
    // The server has let the request in, and waits for the rest of it.
    await scheduler.wait(50);

    expect((await owner.delete(`/auth/passkeys/${lost.id()}`)).status).toBe(200);
    await writer.write(new TextEncoder().encode(JSON.stringify({ response })));
    await writer.close();

    const added = await adding;
    expect(added.status).toBe(401);
    const account = await json<AccountView>(await owner.get("/auth/account"));
    expect(account.passkeys.map((passkey) => passkey.id)).toEqual([kept.id()]);
  });

  test("do not become one more when the passkey is revoked while it signs in", async () => {
    const lost = await softwarePasskey(-7);
    const owner = await setUpOwner(lost);
    await addPasskey(owner, await softwarePasskey(-35));
    const { id } = await json<AccountView>(await owner.get("/auth/account"));
    const options = await json<RequestOptions>(await browser().post("/auth/login/options"));
    const response = await lost.get(options, ORIGIN);

    const signedIn = await runInDurableObject(accountsObject(), async (accounts) => {
      const signingIn = accounts.login(response, { id: "kushi.test", origin: ORIGIN });
      accounts.revokePasskey(id, lost.id());
      return signingIn;
    });

    expect(signedIn).toEqual({ _tag: "UnknownPasskey" });
  });

  test("are signed out by one of them, which stays signed in", async () => {
    const passkey = await softwarePasskey(-7);
    const owner = await setUpOwner(passkey);
    const elsewhere = await signedInWith(passkey);

    expect((await owner.post("/auth/logout/others")).status).toBe(200);

    expect(await isSignedIn(elsewhere)).toBe(false);
    expect(await isSignedIn(owner)).toBe(true);
    // Only a browser that is signed in can do it.
    expect((await elsewhere.post("/auth/logout/others")).status).toBe(401);
    expect(await isSignedIn(owner)).toBe(true);
  });
});

describe("the pages", () => {
  test("the account page sends a browser that is not signed in to sign in", async () => {
    const response = await browser().get("/account");

    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(`${ORIGIN}/login`);
  });

  describe("signing in goes on to", () => {
    /** The path a browser ends up at after signing in at /login?next=…, or the whole address on another site. */
    const afterSigningIn = async (next: string, more = ""): Promise<string> => {
      const html = await (
        await browser().get(`/login?next=${encodeURIComponent(next)}${more}`)
      ).text();
      const written = /data-next="([^"]*)"/.exec(html)?.[1] ?? "";
      const url = new URL(written.replaceAll("&amp;", "&"), `${ORIGIN}/login`);
      return url.origin === ORIGIN ? `${url.pathname}${url.search}${url.hash}` : url.href;
    };

    test.each([
      "/account",
      "/authorize?client_id=a%2Fb&state=x%20y&redirect_uri=https%3A%2F%2Felsewhere.test%2F",
      "/account?google=linked#keys",
    ])("the path on this server it was given: %s", async (next) => {
      expect(await afterSigningIn(next)).toBe(next);
    });

    test.each([
      "",
      "https://elsewhere.test/",
      "javascript:alert(1)",
      "//elsewhere.test/",
      "/\\elsewhere.test/",
      // A browser drops tabs and line breaks from an address before reading it.
      "/\t/elsewhere.test/",
      "/\n/elsewhere.test/",
      "/\r\\elsewhere.test/",
      "\t//elsewhere.test/",
      // On this server as given, but its path alone names another one.
      "/.//elsewhere.test/",
      "/a/..//elsewhere.test/",
      "/%2e//elsewhere.test/",
      // Not an address at all.
      "//[",
    ])("the account page, when given %j", async (next) => {
      expect(await afterSigningIn(next)).toBe("/account");
      expect(await afterSigningIn(next, "&ui_locales=ja")).toBe("/account?ui_locales=ja");
    });
  });

  test("the account page marks passkeys on 256-bit curves as weaker, and suggests a second", async () => {
    const owner = await setUpOwner(await softwarePasskey(-8));

    const html = await (await owner.get("/account")).text();

    expect(html).toContain("EdDSA");
    expect(html).toContain("較弱");
    expect(html).toContain("建議再註冊一把 passkey");
  });

  test("the account page shows how to start a first vault until there is one", async () => {
    const owner = await setUpOwner(await softwarePasskey(-36));

    const before = await (await owner.get("/account")).text();
    const { id } = await json<AccountView>(await owner.get("/auth/account"));
    await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).createVault(id, "筆記");
    const after = await (await owner.get("/account")).text();

    expect(before).toContain("建立第一個筆記庫");
    expect(before).toContain(`<a href="/">`);
    expect(before).toContain("拖到側欄");
    expect(before).toContain("同步到電腦上的目錄");
    expect(before).not.toContain("CLI");
    expect(after).not.toContain("建立第一個筆記庫");
  });

  test("a strong passkey is not marked as weaker", async () => {
    const owner = await setUpOwner(await softwarePasskey(-36));

    const html = await (await owner.get("/account")).text();

    expect(html).toContain("ES512");
    expect(html).not.toContain("較弱");
  });

  test("the passkey registration page's title starts with Kushi, so a password manager names the passkey after it", async () => {
    const html = await (await browser().get("/setup")).text();

    expect(html).toContain("<title>Kushi – 註冊 passkey</title>");
  });

  test("the pages cannot be framed by another site", async () => {
    const response = await browser().get("/setup");

    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    await response.body?.cancel();
  });
});
