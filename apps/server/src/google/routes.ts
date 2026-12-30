// The HTTP routes of the link to Google Calendar, for the account page
// (./google-page.ts); ../auth/routes.ts hands them over for the account
// signed in, once it has checked where the request comes from.
import { languages, matchLanguage } from "@kushi/core/lib/i18n/index.ts";
import { fromPromise } from "@kushi/core/lib/result/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { inLanguage, type Interface } from "../auth/language.ts";
import { accounts } from "../auth/session.ts";
import type { Env } from "../env.ts";
import { reply } from "../reply.ts";
import { googleClient } from "./api.ts";
import { googleMessages } from "./google.messages.ts";
import { GOOGLE_SECTION } from "./google-page.ts";
import { beginLinking, finishLinking, type Linked, unlink } from "./linking.ts";

/** Google's own IDs are addresses: longer than any of those is none. */
const MAX_CALENDAR_ID = 1024;

const backToAccount = (origin: string, linked: Linked, asked: string | null): Response => {
  const path = linked === "linked" ? "/account" : `/account?google=${linked}`;
  const language = matchLanguage(languages, asked === null ? [] : [asked]);
  return Response.redirect(`${origin}${inLanguage(path, language)}#${GOOGLE_SECTION}`, 303);
};

/** Answers `route` when it is one of the link's. */
export const googleRoute = async (
  request: Request,
  env: Env,
  accountId: string,
  route: string,
  { t, asked }: Interface,
): Promise<Response | undefined> => {
  const url = new URL(request.url);
  const client = googleClient(env);
  switch (route) {
    case "POST /auth/google/connect": {
      if (client === undefined) return reply(409, { error: t(googleMessages.notSetUp) });
      const language = t.language();
      return reply(200, {
        url: await beginLinking(env, client, url.origin, accountId, { language, asked }),
      });
    }
    case "GET /auth/google/callback": {
      if (client === undefined) return backToAccount(url.origin, "failed", null);
      const back = await finishLinking(env, client, url.origin, accountId, url.searchParams);
      return backToAccount(url.origin, back.linked, back.asked);
    }
    case "POST /auth/google/calendars": {
      const sent = await fromPromise(
        () => request.json<unknown>(),
        () => undefined,
      );
      const { calendar, shown } = sent._tag === "Ok" && isRecord(sent.value) ? sent.value : {};
      if (
        typeof calendar !== "string" ||
        calendar === "" ||
        calendar.length > MAX_CALENDAR_ID ||
        typeof shown !== "boolean"
      ) {
        return reply(400, { error: t(googleMessages.badChoice) });
      }
      const kept = await accounts(env).chooseGoogleCalendar(accountId, calendar, shown);
      return kept ? reply(200, {}) : reply(409, { error: t(googleMessages.notConnected) });
    }
    case "DELETE /auth/google":
      return reply(200, { revoked: await unlink(env, accountId) });
    default:
      return undefined;
  }
};
