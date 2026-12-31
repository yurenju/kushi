// `pnpm security:check`: compares the settings of the owner's GitHub repo,
// Cloudflare account and deployed Kushi with what they should be. It only
// reads. When to run it and what to do with the result: docs/security.md.
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { cloudflareItems, type Deployment } from "./cloudflare.ts";
import { type Item, judge, report, unread } from "./findings.ts";
import { type GitHubGet, gitHubItems } from "./github.ts";
import { siteItems } from "./site.ts";

export type CheckDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly gitHub: GitHubGet;
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** owner/name on GitHub. */
  readonly repo: string;
  readonly deployment: Deployment;
  readonly stdout: (text: string) => void;
};

/** What wrangler.jsonc, parsed, says of the deployed Worker. */
export const deploymentOf = (config: unknown): Deployment => {
  const texts = (list: string, key: string): readonly string[] => {
    const items = isRecord(config) ? config[list] : undefined;
    return (Array.isArray(items) ? items.filter(isRecord) : []).flatMap((item) => {
      const value = item[key];
      return typeof value === "string" ? [value] : [];
    });
  };
  const worker = isRecord(config) ? config["name"] : undefined;
  const domains = texts("routes", "pattern");
  if (typeof worker !== "string" || domains.length === 0) {
    throw new Error("wrangler.jsonc names no Worker or no domain");
  }
  return { worker, domains, buckets: texts("r2_buckets", "bucket_name") };
};

/** Why the settings for Cloudflare cannot be used; undefined when they can. */
const settingsProblem = (token: string, account: string): string | undefined => {
  if (token === "") return "KUSHI_CHECK_TOKEN is not set. How to run this: docs/security.md.";
  if (token.startsWith("op://")) {
    return "KUSHI_CHECK_TOKEN is a 1Password reference: run this through `op run` (docs/security.md).";
  }
  if (!/^[\x21-\x7e]+$/.test(token)) return "KUSHI_CHECK_TOKEN holds characters no token has.";
  return /^[0-9a-f]{32}$/i.test(account)
    ? undefined
    : "CLOUDFLARE_ACCOUNT_ID is not set to an account ID, which is 32 hexadecimal digits.";
};

/** Runs the check, prints the report and gives the exit code: 0 only when all is as expected. */
export const runCheck = async (deps: CheckDeps): Promise<0 | 1> => {
  const token = deps.env["KUSHI_CHECK_TOKEN"]?.trim() ?? "";
  const account = deps.env["CLOUDFLARE_ACCOUNT_ID"]?.trim() ?? "";
  const problem = settingsProblem(token, account);
  const cloudflare: Promise<readonly Item[]> =
    problem === undefined
      ? cloudflareItems(deps.fetch, { token, account }, deps.deployment)
      : Promise.resolve([{ name: "Cloudflare", expected: undefined, actual: unread(problem) }]);
  const items = await Promise.all([
    gitHubItems(deps.gitHub, deps.repo),
    cloudflare,
    ...deps.deployment.domains.map((domain) => siteItems(deps.fetch, domain)),
  ]);
  const findings = items.flat().map(judge);
  const text = report(findings);
  // Nothing puts the token there; this is in case an answer ever repeats it.
  deps.stdout(problem === undefined ? text.replaceAll(token, "[KUSHI_CHECK_TOKEN]") : text);
  return findings.every(({ result }) => result === "match") ? 0 : 1;
};
