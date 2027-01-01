import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cspHeaders } from "../app-csp.ts";
import { parseJsonc } from "../jsonc.ts";
import { deploymentOf, runCheck } from "./check.ts";
import type { GitHubAnswer } from "./github.ts";

const TOKEN = "check-token-0123456789";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const REPO = "repos/someone/kushi";
const HTML = "<!doctype html><script>boot()</script>";

/** What GitHub answers, by path, when everything is as it should be. */
const gitHubAnswers = (): Record<string, unknown> => ({
  [REPO]: {
    permissions: { admin: true },
    security_and_analysis: {
      secret_scanning: { status: "enabled" },
      secret_scanning_push_protection: { status: "enabled" },
      dependabot_security_updates: { status: "enabled" },
    },
  },
  [`${REPO}/rules/branches/main`]: [
    { type: "update", ruleset_id: 1 },
    { type: "pull_request", ruleset_id: 2, parameters: { required_approving_review_count: 0 } },
    {
      type: "required_status_checks",
      ruleset_id: 2,
      parameters: { required_status_checks: [{ context: "required", integration_id: 15368 }] },
    },
    { type: "non_fast_forward", ruleset_id: 2 },
    { type: "deletion", ruleset_id: 2 },
  ],
  [`${REPO}/rulesets/1`]: { bypass_actors: [{ actor_id: 1, bypass_mode: "exempt" }] },
  [`${REPO}/rulesets/2`]: { bypass_actors: [] },
  [`${REPO}/actions/permissions`]: { sha_pinning_required: true },
  [`${REPO}/actions/permissions/workflow`]: {
    default_workflow_permissions: "read",
    can_approve_pull_request_reviews: false,
  },
  [`${REPO}/environments`]: { environments: [{ name: "production" }] },
  [`${REPO}/environments/production`]: {
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  },
  [`${REPO}/environments/production/deployment-branch-policies`]: {
    branch_policies: [{ name: "main" }],
  },
  [`${REPO}/environments/production/secrets`]: {
    secrets: [{ name: "CLOUDFLARE_API_TOKEN" }, { name: "CLOUDFLARE_ACCOUNT_ID" }],
  },
  [`${REPO}/actions/secrets`]: { secrets: [] },
  [`${REPO}/vulnerability-alerts`]: 204,
  [`${REPO}/collaborators`]: [{ login: "someone" }],
  [`${REPO}/invitations`]: [],
  [`${REPO}/keys`]: [],
  [`${REPO}/hooks`]: [],
});

const token = (name: string, permissions: readonly string[], expires = true) => ({
  name,
  ...(expires ? { expires_on: "2027-12-31T00:00:00Z" } : {}),
  policies: [{ effect: "allow", permission_groups: permissions.map((each) => ({ name: each })) }],
});

const DEPLOY = token("kushi GitHub Actions", [
  "Account Settings Read",
  "Individual Workers Editor",
  "Workers KV Storage Write",
  "Workers R2 Storage Write",
  "Workers Routes Write",
]);

/** What Cloudflare gives as `result`, by path in the account. */
const cloudflareAnswers = (): Record<string, unknown> => ({
  "workers/domains": [{ hostname: "kushi.test", service: "kushi" }],
  "workers/scripts/kushi/subdomain": { enabled: false, previews_enabled: false },
  "workers/scripts/kushi/secrets": [
    { name: "GOOGLE_CLIENT_ID", type: "secret_text" },
    { name: "GOOGLE_CLIENT_SECRET", type: "secret_text" },
  ],
  "r2/buckets/kushi-attachments/domains/managed": { enabled: false },
  "r2/buckets/kushi-attachments/domains/custom": { domains: [] },
  tokens: [DEPLOY],
  "user/tokens": [token("kushi check", ["Workers Metadata Read-Only", "API Tokens Read"])],
});

const PAGE_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'nonce-1f'; style-src 'nonce-1f'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

const siteAnswers = (): Record<string, () => Response> => ({
  "http://kushi.test/": () =>
    new Response(null, { status: 301, headers: { Location: "https://kushi.test/" } }),
  "https://kushi.test/": () =>
    new Response(HTML, {
      headers: {
        "Content-Security-Policy": cspHeaders(HTML).split("Policy: ")[1]?.trim() ?? "",
      },
    }),
  "https://kushi.test/login": () => new Response("", { headers: PAGE_HEADERS }),
});

type World = {
  gitHub: Record<string, unknown>;
  cloudflare: Record<string, unknown>;
  site: Record<string, () => Response>;
  env: Record<string, string>;
  /** Whether Cloudflare says how long its lists are. */
  totals: boolean;
};

/** Runs the check against `change`d answers; also what was asked of Cloudflare and the site. */
const check = async (change: (world: World) => void = () => {}) => {
  const world: World = {
    gitHub: gitHubAnswers(),
    cloudflare: cloudflareAnswers(),
    site: siteAnswers(),
    env: { KUSHI_CHECK_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT },
    totals: true,
  };
  change(world);
  const asked: { url: string; method: string }[] = [];
  let output = "";
  const exitCode = await runCheck({
    env: world.env,
    repo: "someone/kushi",
    deployment: { worker: "kushi", domains: ["kushi.test"], buckets: ["kushi-attachments"] },
    gitHub: async (path): Promise<GitHubAnswer> => {
      const answer = world.gitHub[path.split("?")[0] ?? ""];
      return typeof answer === "number" || answer === undefined
        ? { _tag: "Answer", status: typeof answer === "number" ? answer : 403, body: undefined }
        : { _tag: "Answer", status: 200, body: answer };
    },
    fetch: async (url, init) => {
      asked.push({ url, method: init?.method ?? "GET" });
      const site = world.site[url];
      if (site !== undefined) return site();
      const { pathname } = new URL(url);
      const path = pathname.replace("/client/v4/", "").replace(`accounts/${ACCOUNT}/`, "");
      const result = world.cloudflare[path];
      if (result === undefined) {
        // As fetch may: with what was sent in the message.
        if (url.includes("kushi.test")) throw new Error(`no route to ${url}`);
        return Response.json(
          { success: false, errors: [{ message: `Bearer ${TOKEN} refused` }] },
          { status: 403 },
        );
      }
      const all = Array.isArray(result) ? result : undefined;
      const page = Number(new URL(url).searchParams.get("page") ?? 1);
      return Response.json({
        success: true,
        result: all === undefined ? result : all.slice((page - 1) * 50, page * 50),
        ...(all === undefined || !world.totals
          ? {}
          : { result_info: { per_page: 50, total_count: all.length } }),
      });
    },
    stdout: (text) => (output += text),
  });
  return { exitCode, output, asked };
};

test("everything as expected passes, and only the count is printed", async () => {
  const { exitCode, output } = await check();

  expect(output).toMatch(/^\d+ as expected, 0 different, 0 not read\.\n$/);
  expect(exitCode).toBe(0);
});

test("a setting that differs is named, with what was expected and what is there", async () => {
  const { exitCode, output } = await check(({ gitHub }) => {
    gitHub[`${REPO}/environments/production/deployment-branch-policies`] = {
      branch_policies: [{ name: "main" }, { name: "*" }],
    };
  });

  expect(output).toContain(
    `DIFFERENT  GitHub: branches production takes\n    expected: ["main"]\n    actual:   ["*", "main"]\n`,
  );
  expect(output).toContain("1 different, 0 not read.");
  expect(exitCode).toBe(1);
});

test("a setting that cannot be read fails the check, and is not said to differ", async () => {
  const { exitCode, output } = await check(({ gitHub }) => {
    gitHub[`${REPO}/hooks`] = 404;
  });

  expect(output).toContain(
    `NOT READ  GitHub: webhooks\n    GitHub answered 404 for ${REPO}/hooks?per_page=100.\n`,
  );
  expect(output).toContain("0 different, 1 not read.");
  expect(exitCode).toBe(1);
});

test("a rule on main that someone may bypass does not count", async () => {
  const { output } = await check(({ gitHub }) => {
    gitHub[`${REPO}/rulesets/2`] = { bypass_actors: [{ actor_id: 1, bypass_mode: "always" }] };
  });

  expect(output).toContain("DIFFERENT  GitHub: rules on main that nobody may bypass");
  expect(output).toContain("DIFFERENT  GitHub: checks main requires");
});

test("a ruleset that hides who may bypass it is not read", async () => {
  const { output } = await check(({ gitHub }) => {
    gitHub[`${REPO}/rulesets/2`] = {};
  });

  expect(output).toContain("NOT READ  GitHub: rules on main that nobody may bypass");
});

test("a required check any app may report is not the one of GitHub Actions", async () => {
  const { output } = await check(({ gitHub }) => {
    gitHub[`${REPO}/rules/branches/main`] = [
      {
        type: "required_status_checks",
        ruleset_id: 2,
        parameters: { required_status_checks: [{ context: "required" }] },
      },
    ];
  });

  expect(output).toContain("DIFFERENT  GitHub: checks main requires");
});

test("Dependabot alerts are off at 404 for an admin, and not read for anyone else", async () => {
  const path = `${REPO}/vulnerability-alerts`;
  const off = await check(({ gitHub }) => {
    gitHub[path] = 404;
  });
  const visitor = await check(({ gitHub }) => {
    gitHub[path] = 404;
    gitHub[REPO] = { permissions: { admin: false } };
  });

  expect(off.output).toContain("DIFFERENT  GitHub: Dependabot alerts");
  expect(visitor.output).toContain("NOT READ  GitHub: Dependabot alerts");
});

test("a webhook is named by its host alone", async () => {
  const { output } = await check(({ gitHub }) => {
    gitHub[`${REPO}/hooks`] = [{ config: { url: "https://hooks.test/in/s3cret" } }];
  });

  expect(output).toContain('actual:   ["hooks.test"]');
  expect(output).not.toContain("s3cret");
});

test("public addresses and leftover codes of the Worker are found", async () => {
  const { output } = await check(({ cloudflare }) => {
    cloudflare["workers/scripts/kushi/subdomain"] = { enabled: true, previews_enabled: true };
    cloudflare["workers/scripts/kushi/secrets"] = [{ name: "RECOVERY_CODE" }];
    cloudflare["r2/buckets/kushi-attachments/domains/managed"] = { enabled: true };
  });

  for (const name of [
    "address on workers.dev",
    "preview addresses",
    "secrets of the Worker",
    "kushi-attachments is public on r2.dev",
  ]) {
    expect(output).toContain(`DIFFERENT  Cloudflare: ${name}`);
  }
});

test("an empty list where there must be something is not read: the token may not see it", async () => {
  const { output } = await check(({ cloudflare }) => {
    cloudflare["workers/domains"] = [];
    cloudflare["tokens"] = [];
  });

  expect(output).toContain("NOT READ  Cloudflare: domains of the Worker");
  expect(output).toContain("NOT READ  Cloudflare: API tokens that could change Kushi");
});

test("API tokens without an end, or that could change Kushi, are found on every page", async () => {
  const { output } = await check(({ cloudflare }) => {
    cloudflare["tokens"] = [
      DEPLOY,
      ...Array.from({ length: 55 }, (_, n) => token(`reader ${n}`, ["Workers R2 Storage Read"])),
      token("old preview", ["Workers Scripts Write"], false),
    ];
  });

  expect(output).toContain(
    'API tokens without an end date\n    expected: []\n    actual:   ["old preview"]',
  );
  expect(output).toContain('actual:   ["kushi GitHub Actions", "old preview"]');
});

test("a token that can change the domain's DNS is found", async () => {
  const { output } = await check(({ cloudflare }) => {
    cloudflare["tokens"] = [DEPLOY, token("dns", ["DNS Write"])];
  });

  expect(output).toContain('actual:   ["dns", "kushi GitHub Actions"]');
});

test("a token that reaches nothing of Kushi is left out", async () => {
  const bucket = (name: string, of: string) => ({
    name,
    policies: [
      {
        effect: "allow",
        permission_groups: [{ name: "Workers R2 Storage Bucket Item Write" }],
        resources: { [`com.cloudflare.edge.r2.bucket.${ACCOUNT}_default_${of}`]: "*" },
      },
    ],
  });
  const { output } = await check(({ cloudflare }) => {
    cloudflare["tokens"] = [
      DEPLOY,
      bucket("podcast", "podcast-media"),
      bucket("ours", "kushi-attachments"),
      bucket("every", "*"),
      token("models", ["AI Gateway Run"], false),
    ];
  });

  expect(output).toContain('end date\n    expected: []\n    actual:   ["every", "ours"]');
  expect(output).toContain('actual:   ["every", "kushi GitHub Actions", "ours"]');
  expect(output).not.toContain("podcast");
  expect(output).not.toContain("models");
});

test("a token whose permissions are not all told is not read", async () => {
  for (const policies of [
    undefined,
    [{ effect: "allow", permission_groups: [{ name: "DNS Read" }, { id: "1f" }] }],
    [{ effect: "allow" }],
  ]) {
    const { output } = await check(({ cloudflare }) => {
      cloudflare["tokens"] = [DEPLOY, { name: "odd", expires_on: "2027-12-31", policies }];
    });

    expect(output).toContain("NOT READ  Cloudflare: API tokens that could change Kushi");
    expect(output).toContain('What the token "odd" may do is not told.');
  }
});

test("a list of tokens that does not say how many there are is not read", async () => {
  const { output } = await check((world) => {
    world.totals = false;
  });

  expect(output).toContain("NOT READ  Cloudflare: API tokens without an end date");
});

test("a deploy token that may do more is found", async () => {
  const { output } = await check(({ cloudflare }) => {
    cloudflare["tokens"] = [token("kushi GitHub Actions", ["Workers Admin"])];
  });

  expect(output).toContain('DIFFERENT  Cloudflare: permissions of "kushi GitHub Actions"');
});

test("a refusal by Cloudflare is not read, and the token is never printed", async () => {
  const { exitCode, output } = await check((world) => {
    world.cloudflare = {};
  });

  expect(output).toContain("NOT READ  Cloudflare: domains of the Worker");
  expect(output).toContain("Cloudflare answered 403");
  expect(output).not.toContain(TOKEN);
  expect(exitCode).toBe(1);
});

test("without a token, or with a 1Password reference, Cloudflare is not read and not asked", async () => {
  for (const [value, says] of [
    ["", "KUSHI_CHECK_TOKEN is not set"],
    ["op://vault/item/field", "op run"],
  ] as const) {
    const { exitCode, output, asked } = await check(({ env }) => {
      env["KUSHI_CHECK_TOKEN"] = value;
    });

    expect(output).toContain("NOT READ  Cloudflare\n");
    expect(output).toContain(says);
    expect(asked.some(({ url }) => url.includes("cloudflare.com"))).toBe(false);
    expect(exitCode).toBe(1);
  }
});

test("the site's missing redirect and headers are found", async () => {
  const { output } = await check(({ site }) => {
    site["http://kushi.test/"] = () => new Response(HTML);
    site["https://kushi.test/"] = () => new Response(HTML);
    site["https://kushi.test/login"] = () =>
      new Response("", { headers: { ...PAGE_HEADERS, "X-Frame-Options": "SAMEORIGIN" } });
  });

  expect(output).toContain('expected: "https://kushi.test/"\n    actual:   "answers 200 itself"');
  expect(output).toContain("DIFFERENT  Site: the app's Content-Security-Policy");
  expect(output).toContain("DIFFERENT  Site: X-Frame-Options of the sign-in page");
  expect(output).toContain("0 not read.");
});

test("a site that does not answer is not read", async () => {
  const { output } = await check((world) => {
    world.site = {};
  });

  expect(output).toContain("NOT READ  Site: http:// goes on to https://");
  expect(output).toContain("kushi.test could not be reached.");
  expect(output).toContain("0 different");
});

test("a page that breaks off is not read, and the rest is still reported", async () => {
  const { output } = await check(({ site }) => {
    site["https://kushi.test/"] = () =>
      new Response(new ReadableStream({ pull: (stream) => stream.error(new Error("cut")) }));
  });

  expect(output).toContain("NOT READ  Site: the app's Content-Security-Policy fits its page");
  expect(output).toContain("0 different, 1 not read.");
});

test("rules on main that are no list are not read", async () => {
  const { output } = await check(({ gitHub }) => {
    gitHub[`${REPO}/rules/branches/main`] = { message: "odd" };
  });

  expect(output).toContain("NOT READ  GitHub: rules on main that nobody may bypass");
});

test("nothing but GET is sent", async () => {
  const { asked } = await check();

  expect(new Set(asked.map(({ method }) => method))).toEqual(new Set(["GET"]));
});

test("the Worker, its domain and its bucket come from wrangler.jsonc", () => {
  expect(deploymentOf(parseJsonc(readFileSync("wrangler.jsonc", "utf8")))).toEqual({
    worker: "kushi",
    domains: ["kushi.yurenju.me"],
    buckets: ["kushi-attachments"],
  });
});
