// How the settings of the owner's own Kushi should be, for
// `pnpm security:check`. The reasons: docs/security.md. What the repo already
// says elsewhere (the Worker's domain, its bucket) is read from there.

/** The app on GitHub that runs the workflows: a check of the same name by another does not count. */
const GITHUB_ACTIONS = 15368;

/** The API token CI deploys with, as scripts/setup-cloudflare.sh names it. */
const DEPLOY_TOKEN = "kushi GitHub Actions";

export const EXPECTED = {
  mainRules: ["pull_request", "required_status_checks", "non_fast_forward", "deletion"],
  requiredChecks: [{ context: "required", app: GITHUB_ACTIONS }],
  productionSecrets: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"],
  /**
   * The registration codes are not here: a RECOVERY_CODE left behind lets
   * whoever has it in, so both go once they are used.
   */
  workerSecrets: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  deployToken: DEPLOY_TOKEN,
  deployTokenPermissions: [
    "Account Settings Read",
    "Individual Workers Editor",
    "Workers KV Storage Write",
    "Workers R2 Storage Write",
    "Workers Routes Write",
  ],
} as const;
