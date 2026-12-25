// What one MCP request may touch: the OAuth grant behind its token, and the
// answers tools give. Every tool goes through `openVault`, which checks the
// credential the same way the API does (../access/access.ts).
import type { CallToolResult } from "@modelcontextprotocol/server";
import { fromPromise, match } from "@kushi/core/lib/result/index.ts";
import type { ErrorBody } from "@kushi/core/sync/http-server-vault.ts";
import type { Env } from "../env.ts";
import { type Ability, access, type Credential } from "../access/access.ts";
import { grantsOf } from "../oauth/grants.ts";
import type { TaskProblem } from "../vault/tasks.ts";
import type { VaultObject } from "../vault/vault-object.ts";

/** The grant behind the token of the request a tool answers. */
export type McpGrant = {
  readonly env: Env;
  /** The server's origin, as the request had it. */
  readonly origin: string;
  /** An OAuth grant: /mcp takes no integration key. */
  readonly credential: Extract<Credential, { readonly _tag: "Grant" }>;
};

/** The name the user granted the client under. */
export const grantedName = async ({ env, origin, credential }: McpGrant): Promise<string> => {
  if (credential.clientName !== undefined) return credential.clientName;
  // A grant from before it kept the name: the list of grants has it.
  const grants = await fromPromise(
    () => grantsOf(origin, env, credential.accountId),
    () => undefined,
  );
  const listed = grants._tag === "Ok" ? grants.value : [];
  const grant = listed.find(({ id }) => id === credential.grantId);
  // Not to know the name is no reason to refuse; the change is still told from the app's.
  return grant?.clientName ?? credential.auth.clientId ?? "MCP";
};

/** A tool's answer: `value` as structured content, and as JSON text for clients that read only text. */
export const success = (value: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
  structuredContent: value,
});

/**
 * Why a tool refused: an error of the sync protocol, or one only tools have
 * (a path that cannot be in a vault, a file that is not a note or not UTF-8 text, arguments
 * the API would answer `invalid_request` to).
 */
export type ToolError =
  | Pick<ErrorBody, "error" | "current">
  | TaskProblem
  | {
      readonly error:
        | "invalid_path"
        | "not_a_note"
        | "not_text"
        | "invalid_request"
        | "use_task_tools";
    };

/** A tool's refusal: its error code, and a sentence an agent can act on. */
export const failure = (body: ToolError, message: string): CallToolResult => ({
  content: [{ type: "text", text: message }],
  structuredContent: { ...body },
  isError: true,
});

export type VaultStub = DurableObjectStub<VaultObject>;

/**
 * The vault `id`, when the grant covers it with the ability `need`; otherwise
 * the refusal to answer with. A vault the grant does not cover is not found,
 * so a client cannot tell it from one that does not exist.
 */
export const openVault = async (
  grant: McpGrant,
  id: string,
  need: Ability,
): Promise<{ readonly vault: VaultStub } | { readonly refusal: CallToolResult }> => {
  const allowed = await access(grant.env, grant.credential, { vault: id, need });
  return match(allowed, {
    Allowed: () => ({ vault: grant.env.VAULT.get(grant.env.VAULT.idFromName(id)) }),
    OutOfReach: () => ({
      refusal: failure({ error: "not_found" }, `No vault "${id}" is shared with you.`),
    }),
    MissingAbility: () => ({
      refusal: failure(
        { error: "forbidden" },
        `You may only read vault "${id}". Ask the user to grant write access.`,
      ),
    }),
  });
};
