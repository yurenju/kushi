import { PUBLISHING_PROBLEMS } from "../../publishing-http.ts";
import { field } from "../field.ts";

/** The API's routes, below `/api/vaults` but for `events`, named as in their URLs. */
export const API_ROUTES = [
  /** `/api/vaults` itself. */
  "vaults",
  /** `/api/vaults/:id` itself: deleting the vault. */
  "vault",
  "restore",
  /** What a vault has in it, told before it is deleted. */
  "contents",
  "list",
  "changes",
  "search",
  "files",
  "thumbnail",
  "folders",
  "live",
  "move",
  "notes",
  "links",
  "history",
  "version",
  "trash",
  /** Reading a file in the trash. */
  "trashed",
  "append",
  "activity",
  "reports",
  "path-key",
  /** Publishing (發布): what the app needs to know of the GitHub token. */
  "publishing",
  /** Storing or deleting that token. */
  "github-token",
  /** Publishing a note, and taking its article down. */
  "publish",
  "unpublish",
  /** `/api/events`: the events (行程) of Google Calendar. */
  "events",
] as const;

/** What a request asked the server for. */
export const SERVER_ROUTES = [
  ...API_ROUTES,
  /** An API route this server does not have. */
  "unknown",
  "mcp",
  /** The WebSocket that pushes a vault's changes. */
  "live-connection",
  // Signing in and granting access.
  "sign-in",
  "account",
  "authorize",
  "token",
  "register",
  /** What the server says about itself, for clients: `/.well-known/`, client documents. */
  "metadata",
  /** The app's static files, and everything else. */
  "app",
] as const;
export type ServerRoute = (typeof SERVER_ROUTES)[number];

/** The HTTP methods a device asks the API with. */
export const CLIENT_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as const;
/** Those a server is asked with: a browser asks first (`OPTIONS`) whether it may from elsewhere. */
export const SERVER_METHODS = [...CLIENT_METHODS, "OPTIONS"] as const;

/** The tools of the server's MCP. */
export const MCP_TOOLS = [
  "list_vaults",
  "list_notes",
  "read_note",
  "read_file",
  "write_note",
  "create_note",
  "delete_note",
  "append_note",
  "search",
  "move",
  "note_history",
  "read_note_version",
  "restore_note_version",
  "list_trash",
  "restore_from_trash",
  "list_tasks",
  "add_task",
  "update_task",
] as const;

/**
 * Why the token endpoint refused a request. The words are the OAuth
 * provider's own (`internal.reason` of its `onError`), for those that tell
 * something about a grant or its client; any other is told as "other".
 */
export const TOKEN_REFUSALS = [
  /** The grant was not used for too long, or reached the longest it may last. */
  "refresh_token_expired",
  /** There is no such grant, or no longer: a `GrantEnded` may say why. */
  "grant_not_found",
  /** The grant is there, and the token is none of its two newest. */
  "refresh_token_mismatch",
  "refresh_token_missing",
  "refresh_token_malformed",
  /** The grant is another client's. */
  "client_mismatch",
  "client_not_found",
  "client_id_missing",
  /** The client's metadata document could not be read. */
  "metadata_resolution_failed",
  // Trading an authorization code for the first tokens.
  "code_mismatch",
  /** The code came a second time; the provider ends the grant. */
  "code_replayed",
  "code_verifier_mismatch",
  /** KV took no more writes for the moment; the client may try again. */
  "kv_rate_limited",
  "other",
] as const;
export type TokenRefusal = (typeof TOKEN_REFUSALS)[number];

/**
 * A request the server answered. An operation whose ID is the client's when
 * the request names one, so it joins what the device recorded of it.
 */
export const serverRequest = {
  route: field.oneOf(SERVER_ROUTES),
  method: field.optional(field.oneOf(SERVER_METHODS)),
  /** The HTTP status; 500 when the server failed on an exception. */
  status: field.optional(field.number),
  durationMs: field.number,
  /** Checking the credential and its reach, then doing what was asked. */
  steps: field.optional(field.steps(["authorize", "answer"])),
  /** The size of the request's body, in bytes, when the client said it. */
  requestBytes: field.optional(field.number),
  /** The client's ID of this request (`REQUEST_HEADER`). */
  request: field.optional(field.id),
  /** The file or folder it is about; for a move, where it was. */
  path: field.optional(field.path),
  /** For a move: where it goes. */
  to: field.optional(field.path),
  /** For MCP: the tool called. */
  tool: field.optional(field.oneOf(MCP_TOOLS)),
  /** For a tool: whether it did what was asked, said why not, or failed on an exception. */
  outcome: field.optional(field.oneOf(["ok", "refused", "failed"])),
  /** For `events`: how reading Google Calendar went; `ended`: the account has to be linked again. */
  google: field.optional(field.oneOf(["off", "ok", "partial", "ended", "unavailable"])),
  /** For `events`: how many there were. */
  events: field.optional(field.number),
  /** For `publish`, `unpublish` and `github-token`: how it went, or what the app is told was wrong. */
  publishing: field.optional(field.oneOf(["ok", ...PUBLISHING_PROBLEMS])),
  /** For `token`: why it was refused. */
  refused: field.optional(field.oneOf(TOKEN_REFUSALS)),
};
