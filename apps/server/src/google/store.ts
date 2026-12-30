// What the accounts' Durable Object keeps of each account's link to Google
// Calendar (ADR 0026): the refresh token, the calendars chosen, and the
// states of links under way. AccountObject calls these with its own storage.
import type { Access } from "./api.ts";

/** An account's link to a Google account. It stays on the server: it holds the tokens. */
export type GoogleLink = {
  /** The address of the Google account: the ID of its own calendar. */
  readonly googleAccount: string;
  readonly refreshToken: string;
  /** The client it was given to: no other one can use it. */
  readonly clientId: string;
  readonly linkedAt: number;
  /** When the events were last read; null: never. */
  readonly lastReadAt: number | null;
  /** Google no longer takes it: the person has to link it again. */
  readonly ended: boolean;
  readonly access: Access | null;
  /** The IDs of the calendars chosen. */
  readonly calendars: readonly string[];
};

/** A link under way: what coming back from Google needs. */
export type GoogleState = {
  readonly verifier: string;
  /** The language the app asked the pages to be in. */
  readonly asked: string | null;
};

const STATE_TTL_MS = 10 * 60 * 1000;

type LinkRow = {
  google_account: string;
  refresh_token: string;
  client_id: string;
  linked_at: number;
  last_read_at: number | null;
  ended: number;
  access_token: string | null;
  access_expires_at: number | null;
};

export const googleStore = (sql: SqlStorage) => {
  const calendarsOf = (accountId: string): string[] =>
    sql
      .exec<{ calendar_id: string }>(
        "SELECT calendar_id FROM google_calendars WHERE account_id = ? ORDER BY calendar_id",
        accountId,
      )
      .toArray()
      .map((row) => row.calendar_id);

  const link = (accountId: string): GoogleLink | undefined => {
    const row = sql
      .exec<LinkRow>("SELECT * FROM google_links WHERE account_id = ?", accountId)
      .toArray()[0];
    if (row === undefined) return undefined;
    return {
      googleAccount: row.google_account,
      refreshToken: row.refresh_token,
      clientId: row.client_id,
      linkedAt: row.linked_at,
      lastReadAt: row.last_read_at,
      ended: row.ended === 1,
      access:
        row.access_token === null || row.access_expires_at === null
          ? null
          : { token: row.access_token, expiresAt: row.access_expires_at },
      calendars: calendarsOf(accountId),
    };
  };

  const choose = (accountId: string, calendar: string, shown: boolean): void => {
    sql.exec(
      shown
        ? "INSERT OR IGNORE INTO google_calendars (account_id, calendar_id) VALUES (?, ?)"
        : "DELETE FROM google_calendars WHERE account_id = ? AND calendar_id = ?",
      accountId,
      calendar,
    );
  };

  return {
    link,

    /** Keeps the state of a link just begun, by its hash. */
    begin: (stateHash: string, accountId: string, state: GoogleState): void => {
      const now = Date.now();
      sql.exec("DELETE FROM google_states WHERE expires_at < ?", now);
      sql.exec(
        "INSERT INTO google_states (state_hash, account_id, verifier, asked, expires_at) VALUES (?, ?, ?, ?, ?)",
        stateHash,
        accountId,
        state.verifier,
        state.asked,
        now + STATE_TTL_MS,
      );
    },

    /** Uses up a state: undefined for one unknown, used, too old, or of another account. */
    take: (stateHash: string, accountId: string): GoogleState | undefined => {
      const row = sql
        .exec<{ account_id: string; verifier: string; asked: string | null; expires_at: number }>(
          "DELETE FROM google_states WHERE state_hash = ? RETURNING account_id, verifier, asked, expires_at",
          stateHash,
        )
        .toArray()[0];
      return row === undefined || row.account_id !== accountId || row.expires_at < Date.now()
        ? undefined
        : { verifier: row.verifier, asked: row.asked };
    },

    /**
     * Keeps a new link in place of any before it. The calendars chosen stay
     * when it is to the same Google account; for another one, they are
     * `preselected`. False, and nothing kept, when the link there is no
     * longer has the refresh token `expected` (undefined: there was none).
     */
    save: (
      accountId: string,
      made: Pick<GoogleLink, "googleAccount" | "refreshToken" | "clientId"> & {
        readonly access: Access;
      },
      preselected: readonly string[],
      expected: string | undefined,
    ): boolean => {
      const before = link(accountId);
      if (before?.refreshToken !== expected) return false;
      const same = before?.googleAccount === made.googleAccount;
      if (!same) sql.exec("DELETE FROM google_calendars WHERE account_id = ?", accountId);
      sql.exec(
        `INSERT OR REPLACE INTO google_links
           (account_id, google_account, refresh_token, client_id, linked_at, last_read_at, ended, access_token, access_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        accountId,
        made.googleAccount,
        made.refreshToken,
        made.clientId,
        Date.now(),
        same ? before.lastReadAt : null,
        made.access.token,
        made.access.expiresAt,
      );
      if (!same) for (const calendar of preselected) choose(accountId, calendar, true);
      return true;
    },

    choose,

    // The next three are told by the refresh token they are about: the link
    // may have been replaced or removed while Google was being asked.

    renewed: (accountId: string, refreshToken: string, access: Access): void => {
      sql.exec(
        "UPDATE google_links SET access_token = ?, access_expires_at = ? WHERE account_id = ? AND refresh_token = ?",
        access.token,
        access.expiresAt,
        accountId,
        refreshToken,
      );
    },
    ended: (accountId: string, refreshToken: string): void => {
      sql.exec(
        "UPDATE google_links SET ended = 1, access_token = NULL, access_expires_at = NULL WHERE account_id = ? AND refresh_token = ?",
        accountId,
        refreshToken,
      );
    },
    read: (accountId: string, refreshToken: string): void => {
      sql.exec(
        "UPDATE google_links SET last_read_at = ? WHERE account_id = ? AND refresh_token = ?",
        Date.now(),
        accountId,
        refreshToken,
      );
    },

    /** Forgets the link and the calendars chosen; gives what it was. */
    remove: (accountId: string): GoogleLink | undefined => {
      const before = link(accountId);
      sql.exec("DELETE FROM google_calendars WHERE account_id = ?", accountId);
      sql.exec("DELETE FROM google_links WHERE account_id = ?", accountId);
      sql.exec("DELETE FROM google_states WHERE account_id = ?", accountId);
      return before;
    },
  };
};
