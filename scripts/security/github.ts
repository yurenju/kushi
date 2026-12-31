// The settings of the GitHub repo, read with the owner's own `gh`.
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { EXPECTED } from "./expected.ts";
import { type Item, read, type Reading, unread } from "./findings.ts";

/** What GitHub answered to a GET: the status, and the body when it is JSON. */
export type GitHubAnswer =
  | { readonly _tag: "Answer"; readonly status: number; readonly body: unknown }
  | { readonly _tag: "NoAnswer"; readonly why: string };

/** GETs `path` of the REST API. */
export type GitHubGet = (path: string) => Promise<GitHubAnswer>;

const records = (value: unknown): readonly Readonly<Record<string, unknown>>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

/** Reads `path`, and what `pick` finds in the answer; undefined there means it was not in it. */
const reading = async (
  get: GitHubGet,
  path: string,
  pick: (body: unknown) => unknown,
): Promise<Reading> => {
  const answer = await get(path);
  if (answer._tag === "NoAnswer") return unread(answer.why);
  if (answer.status !== 200) return unread(`GitHub answered ${answer.status} for ${path}.`);
  const value = pick(answer.body);
  return value === undefined
    ? unread(`GitHub's answer for ${path} does not have it; the account may lack admin rights.`)
    : read(value);
};

const field =
  (name: string, ...inner: readonly string[]) =>
  (body: unknown): unknown =>
    [name, ...inner].reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), body);

/** The `key` of each record in the list a body holds under `list`, or is itself. */
const each =
  (key: string, list?: string) =>
  (body: unknown): unknown => {
    const items = list === undefined ? body : field(list)(body);
    return Array.isArray(items) ? records(items).map((item) => item[key]) : undefined;
  };

/**
 * The rules on main that nobody may bypass, by type. A rule in a ruleset with
 * someone on its bypass list holds back only the others, so it does not count.
 */
const rulesForAll = async (
  get: GitHubGet,
  repo: string,
): Promise<ReadonlyMap<unknown, unknown> | string> => {
  const onMain = await get(`${repo}/rules/branches/main?per_page=100`);
  if (onMain._tag === "NoAnswer") return onMain.why;
  if (onMain.status !== 200) return `GitHub answered ${onMain.status} for the rules on main.`;
  const rules = records(onMain.body);
  const rulesets = new Set(rules.map((rule) => rule["ruleset_id"]));
  const found = new Map<unknown, unknown>();
  for (const id of rulesets) {
    const ruleset = await get(`${repo}/rulesets/${String(id)}`);
    const bypass = ruleset._tag === "Answer" ? field("bypass_actors")(ruleset.body) : undefined;
    // GitHub leaves the list out for an account that may not change the ruleset.
    if (!Array.isArray(bypass)) return `Who may bypass ruleset ${String(id)} is not told.`;
    if (bypass.length > 0) continue;
    for (const rule of rules.filter((one) => one["ruleset_id"] === id)) {
      found.set(rule["type"], rule["parameters"]);
    }
  }
  return found;
};

const mainItems = async (get: GitHubGet, repo: string): Promise<readonly Item[]> => {
  const rules = await rulesForAll(get, repo);
  const of = (pick: (found: ReadonlyMap<unknown, unknown>) => unknown): Reading =>
    typeof rules === "string" ? unread(rules) : read(pick(rules));
  return [
    {
      name: "GitHub: rules on main that nobody may bypass",
      expected: EXPECTED.mainRules,
      actual: of((found) => EXPECTED.mainRules.filter((type) => found.has(type))),
    },
    {
      name: "GitHub: checks main requires",
      expected: EXPECTED.requiredChecks,
      actual: of((found) =>
        records(field("required_status_checks")(found.get("required_status_checks"))).map(
          ({ context, integration_id: app }) => ({ context, app }),
        ),
      ),
    },
  ];
};

/** On when GitHub answers 204, off when 404; but it answers 404 to one who may not know, too. */
const alerts = async (get: GitHubGet, repo: string): Promise<Reading> => {
  const access = await get(repo);
  if (access._tag === "NoAnswer") return unread(access.why);
  if (field("permissions", "admin")(access.body) !== true) {
    return unread("Only an admin of the repo can read it.");
  }
  const answer = await get(`${repo}/vulnerability-alerts`);
  if (answer._tag === "NoAnswer") return unread(answer.why);
  if (answer.status === 204) return read("on");
  if (answer.status === 404) return read("off");
  return unread(`GitHub answered ${answer.status}.`);
};

/** Where each webhook sends to: the host alone, as the rest of a URL may be a secret. */
const hookHosts = (body: unknown): unknown =>
  Array.isArray(body)
    ? records(body).map((hook) => {
        const url = field("config", "url")(hook);
        return typeof url === "string" && URL.canParse(url) ? new URL(url).host : "unknown";
      })
    : undefined;

/** Every setting of `name` (owner/repo) the command checks. */
export const gitHubItems = async (get: GitHubGet, name: string): Promise<readonly Item[]> => {
  const repo = `repos/${name}`;
  const production = `${repo}/environments/production`;
  const [owner] = name.split("/");
  const item = async (
    title: string,
    expected: unknown,
    path: string,
    pick: (body: unknown) => unknown,
  ): Promise<Item> => ({
    name: `GitHub: ${title}`,
    expected,
    actual: await reading(get, path, pick),
  });
  const security = (setting: string) => field("security_and_analysis", setting, "status");

  const groups = await Promise.all([
    mainItems(get, repo),
    Promise.all([
      item(
        "actions must be pinned to a commit",
        true,
        `${repo}/actions/permissions`,
        field("sha_pinning_required"),
      ),
      item(
        "what a workflow's token may do by default",
        "read",
        `${repo}/actions/permissions/workflow`,
        field("default_workflow_permissions"),
      ),
      item(
        "workflows may approve pull requests",
        false,
        `${repo}/actions/permissions/workflow`,
        field("can_approve_pull_request_reviews"),
      ),
      item(
        "environments",
        ["production"],
        `${repo}/environments?per_page=100`,
        each("name", "environments"),
      ),
      item(
        "production takes only the branches chosen for it",
        { protected_branches: false, custom_branch_policies: true },
        production,
        field("deployment_branch_policy"),
      ),
      item(
        "branches production takes",
        ["main"],
        `${production}/deployment-branch-policies?per_page=100`,
        each("name", "branch_policies"),
      ),
      item(
        "secrets of production",
        EXPECTED.productionSecrets,
        `${production}/secrets?per_page=100`,
        each("name", "secrets"),
      ),
      item(
        "secrets of the whole repo",
        [],
        `${repo}/actions/secrets?per_page=100`,
        each("name", "secrets"),
      ),
      item("secret scanning", "enabled", repo, security("secret_scanning")),
      item(
        "secrets are held back when pushed",
        "enabled",
        repo,
        security("secret_scanning_push_protection"),
      ),
      item("Dependabot security updates", "enabled", repo, security("dependabot_security_updates")),
      item(
        "collaborators",
        [owner],
        `${repo}/collaborators?affiliation=all&per_page=100`,
        each("login"),
      ),
      item("invitations", [], `${repo}/invitations?per_page=100`, (body) =>
        Array.isArray(body) ? records(body).map(field("invitee", "login")) : undefined,
      ),
      item("deploy keys", [], `${repo}/keys?per_page=100`, each("title")),
      item("webhooks", [], `${repo}/hooks?per_page=100`, hookHosts),
    ]),
  ]);
  return [
    ...groups.flat(),
    { name: "GitHub: Dependabot alerts", expected: "on", actual: await alerts(get, repo) },
  ];
};
