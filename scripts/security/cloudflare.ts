// The settings of the Cloudflare account, read with a token that can only read.
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { EXPECTED } from "./expected.ts";
import { type Item, read, type Reading, unread } from "./findings.ts";

/** What the repo says of the deployed Worker. */
export type Deployment = {
  readonly worker: string;
  readonly domains: readonly string[];
  readonly buckets: readonly string[];
};

type Get = (url: string, init?: RequestInit) => Promise<Response>;

type Answer =
  | { readonly _tag: "Result"; readonly result: unknown; readonly pages: number }
  | { readonly _tag: "NoResult"; readonly why: string };

const API = "https://api.cloudflare.com/client/v4";

const records = (value: unknown): readonly Readonly<Record<string, unknown>>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const strings = (values: readonly unknown[]): readonly string[] =>
  values.filter((value) => typeof value === "string");

/** An API token as listed: never its value, which Cloudflare does not give. */
type Token = {
  readonly name: string;
  readonly expires: boolean;
  readonly permissions: readonly string[];
};

const tokenOf = (listed: Readonly<Record<string, unknown>>): Token => ({
  name: String(listed["name"]),
  expires: typeof listed["expires_on"] === "string",
  permissions: records(listed["policies"])
    .filter(({ effect }) => effect !== "deny")
    .flatMap((policy) => strings(records(policy["permission_groups"]).map(({ name }) => name))),
});

/** Whether the token could change Kushi: its Worker, what it keeps, or the tokens themselves. */
const canChangeKushi = ({ permissions }: Token): boolean =>
  permissions.some((name) => /Workers|R2|API Tokens/.test(name) && !/\bRead\b/.test(name));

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
    const total = Number(info["total_count"] ?? 0) / Number(info["per_page"] ?? 1);
    return { _tag: "Result", result: body["result"], pages: Math.ceil(total) };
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
  return [...worker, ...buckets, ...(await tokenItems(ask, account))];
};

/** What the account's and the owner's API tokens may do, and whether they end. */
const tokenItems = async (
  ask: (path: string) => Promise<Answer>,
  account: string,
): Promise<readonly Item[]> => {
  /** Every token listed at `path`; why not, when they cannot be. */
  const list = async (path: string): Promise<readonly Token[] | string> => {
    const tokens: Token[] = [];
    for (let page = 1, pages = 1; page <= pages; page++) {
      const answer = await ask(`${path}?per_page=50&page=${page}`);
      if (answer._tag === "NoResult") return answer.why;
      ({ pages } = answer);
      tokens.push(...records(answer.result).map(tokenOf));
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
      actual: of(() => tokens.filter(({ expires }) => !expires).map(({ name }) => name)),
    },
    {
      name: "Cloudflare: API tokens that could change Kushi",
      expected: [EXPECTED.deployToken],
      actual: of(() => tokens.filter(canChangeKushi).map(({ name }) => name)),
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
