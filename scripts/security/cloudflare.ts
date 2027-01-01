// The settings of the Cloudflare account, read with a token that can only read.
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { type Get, records } from "./answers.ts";
import { EXPECTED } from "./expected.ts";
import { type Item, read, type Reading, unread } from "./findings.ts";

/** What the repo says of the deployed Worker. */
export type Deployment = {
  readonly worker: string;
  readonly domains: readonly string[];
  readonly buckets: readonly string[];
};

type Answer =
  | { readonly _tag: "Result"; readonly result: unknown; readonly total: number }
  | { readonly _tag: "NoResult"; readonly why: string };

const API = "https://api.cloudflare.com/client/v4";

/** An API token as listed: never its value, which Cloudflare does not give. */
type Token = {
  readonly name: string;
  readonly expires: boolean;
  readonly permissions: readonly string[];
  /** Whether anything of Kushi is in its reach, to read or to change. */
  readonly reachesKushi: boolean;
};

const BUCKET = "com.cloudflare.edge.r2.bucket.";

/** Whether `policy` is for R2 buckets by name, none of them in `buckets`. */
const onlyOtherBuckets = (
  policy: Readonly<Record<string, unknown>>,
  buckets: readonly string[],
): boolean => {
  const resources = isRecord(policy["resources"]) ? Object.keys(policy["resources"]) : [];
  return (
    resources.length > 0 &&
    resources.every(
      (each) =>
        each.startsWith(BUCKET) &&
        !each.includes("*") &&
        !buckets.some((bucket) => each.endsWith(`_${bucket}`)),
    )
  );
};

/** Calls AI models, and nothing else. */
const isForModels = (permission: string): boolean =>
  /^(Individual )?AI Gateway Run$/.test(permission);

/** Undefined when what it may do is not all told: that must not pass for doing nothing. */
const tokenOf = (
  listed: Readonly<Record<string, unknown>>,
  buckets: readonly string[],
): Token | undefined => {
  const policies = records(listed["policies"])
    .filter(({ effect }) => effect !== "deny")
    .map((policy) => ({
      names: records(policy["permission_groups"]).map(({ name }) => name),
      elsewhere: onlyOtherBuckets(policy, buckets),
    }));
  const names = policies.flatMap((policy) => policy.names);
  const told = names.filter((name) => typeof name === "string");
  const isTold = told.length === names.length && policies.every((each) => each.names.length > 0);
  return policies.length === 0 || !isTold
    ? undefined
    : {
        name: String(listed["name"]),
        expires: typeof listed["expires_on"] === "string",
        permissions: told,
        reachesKushi: policies.some(
          (each) => !each.elsewhere && !each.names.every((name) => isForModels(String(name))),
        ),
      };
};

/**
 * Whether the token could change Kushi: it can do more than read. Of any kind,
 * as one for DNS could send the domain elsewhere, and a list of the harmful
 * kinds would miss some.
 */
const canChange = ({ permissions, reachesKushi }: Token): boolean =>
  reachesKushi && permissions.some((name) => !/\bRead\b/.test(name) && !isForModels(name));

/** Every setting of the account the command checks. */
export const cloudflareItems = async (
  get: Get,
  settings: { readonly token: string; readonly account: string },
  deployment: Deployment,
): Promise<readonly Item[]> => {
  const { account, token } = settings;
  const ask = async (path: string): Promise<Answer> => {
    // Its message may hold the request, and with it the token: not printed.
    const response = await get(`${API}/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    }).catch(() => undefined);
    if (response === undefined)
      return { _tag: "NoResult", why: "Cloudflare could not be reached." };
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok || !isRecord(body) || body["success"] !== true) {
      return {
        _tag: "NoResult",
        why: `Cloudflare answered ${response.status}: the token may lack a permission (docs/security.md).`,
      };
    }
    const info = isRecord(body["result_info"]) ? body["result_info"] : {};
    return { _tag: "Result", result: body["result"], total: Number(info["total_count"]) };
  };
  const reading = async (path: string, pick: (result: unknown) => unknown): Promise<Reading> => {
    const answer = await ask(path);
    if (answer._tag === "NoResult") return unread(answer.why);
    const value = pick(answer.result);
    return value === undefined ? unread("Cloudflare's answer does not have it.") : read(value);
  };

  const script = `accounts/${account}/workers/scripts/${deployment.worker}`;
  const item = async (
    name: string,
    expected: unknown,
    path: string,
    pick: (result: unknown) => unknown,
  ): Promise<Item> => ({
    name: `Cloudflare: ${name}`,
    expected,
    actual: await reading(path, pick),
  });
  const flag = (name: string) => (result: unknown) => (isRecord(result) ? result[name] : undefined);

  const worker = await Promise.all([
    item(
      "domains of the Worker",
      deployment.domains,
      `accounts/${account}/workers/domains?service=${deployment.worker}`,
      // A token that may not see them gets an empty list, not a refusal.
      (result) => {
        const hosts = records(result).map(({ hostname }) => hostname);
        return hosts.length === 0 ? undefined : hosts;
      },
    ),
    item("address on workers.dev", false, `${script}/subdomain`, flag("enabled")),
    item("preview addresses", false, `${script}/subdomain`, flag("previews_enabled")),
    item("secrets of the Worker", EXPECTED.workerSecrets, `${script}/secrets`, (result) =>
      Array.isArray(result) ? records(result).map(({ name }) => name) : undefined,
    ),
  ]);
  const buckets = await Promise.all(
    deployment.buckets.flatMap((bucket) => {
      const path = `accounts/${account}/r2/buckets/${bucket}/domains`;
      return [
        item(`${bucket} is public on r2.dev`, false, `${path}/managed`, flag("enabled")),
        item(`public domains of ${bucket}`, [], `${path}/custom`, (result) =>
          isRecord(result) && Array.isArray(result["domains"])
            ? records(result["domains"]).map(({ domain }) => domain)
            : undefined,
        ),
      ];
    }),
  );
  return [...worker, ...buckets, ...(await tokenItems(ask, account, deployment.buckets))];
};

/** What the account's and the owner's API tokens may do, and whether they end. */
const tokenItems = async (
  ask: (path: string) => Promise<Answer>,
  account: string,
  buckets: readonly string[],
): Promise<readonly Item[]> => {
  /** Every token listed at `path`; why not, when they cannot be. */
  const list = async (path: string): Promise<readonly Token[] | string> => {
    const tokens: Token[] = [];
    for (let page = 1, total = Infinity; tokens.length < total; page++) {
      const answer = await ask(`${path}?per_page=50&page=${page}`);
      if (answer._tag === "NoResult") return answer.why;
      ({ total } = answer);
      const listed = records(answer.result);
      if (Number.isNaN(total) || (listed.length === 0 && tokens.length < total)) {
        return "Cloudflare did not list every token.";
      }
      for (const each of listed) {
        const token = tokenOf(each, buckets);
        if (token === undefined)
          return `What the token "${String(each["name"])}" may do is not told.`;
        tokens.push(token);
      }
    }
    // The deploy token is in one list, the one this command uses in the other.
    return tokens.length === 0
      ? "Cloudflare listed no token, though there is at least one."
      : tokens;
  };
  const lists = await Promise.all([list(`accounts/${account}/tokens`), list("user/tokens")]);
  const failed = lists.find((each) => typeof each === "string");
  const tokens = lists.flatMap((each) => (typeof each === "string" ? [] : each));
  const of = (pick: () => unknown): Reading =>
    failed === undefined ? read(pick()) : unread(failed);
  return [
    {
      name: "Cloudflare: API tokens without an end date",
      expected: [],
      actual: of(() =>
        tokens
          .filter(({ expires, reachesKushi }) => reachesKushi && !expires)
          .map(({ name }) => name),
      ),
    },
    {
      name: "Cloudflare: API tokens that could change Kushi",
      expected: [EXPECTED.deployToken],
      actual: of(() => tokens.filter(canChange).map(({ name }) => name)),
    },
    {
      name: `Cloudflare: permissions of "${EXPECTED.deployToken}"`,
      expected: EXPECTED.deployTokenPermissions,
      actual: of(
        () =>
          tokens.find(({ name }) => name === EXPECTED.deployToken)?.permissions ?? "no such token",
      ),
    },
  ];
};
