import { field } from "../field.ts";

/**
 * The server ended a grant (what a device or an MCP client signed in with)
 * before its time. Told as it happens: afterwards a refresh only learns that
 * there is no such grant. It shares the operation of the request that ended it.
 */
export const grantEnded = {
  /** The grant's ID, as on the account page; never a token. */
  grant: field.id,
  /**
   * `revoked`: on the account page. `signedOut`: the client gave its refresh
   * token back. `reused`: a refresh token came again after its successor was used.
   */
  reason: field.oneOf(["revoked", "signedOut", "reused"]),
};
