// What the deployed Kushi answers to ordinary requests: HTTPS, and the headers
// that keep others' scripts and frames out. It attacks nothing.
import { cspHeaders } from "../app-csp.ts";
import type { Get } from "./answers.ts";
import { type Item, read, type Reading, unread } from "./findings.ts";

/** The page's policy, a directive a line, without what changes with each answer. */
const directives = (policy: string): readonly string[] =>
  policy
    .replaceAll(/'nonce-[^']+'/g, "'nonce'")
    .split(";")
    .map((directive) => directive.trim());

/** The server's own pages, as apps/server/src/auth/pages.ts answers them. */
const PAGE = {
  "Content-Security-Policy": directives(
    "default-src 'none'; script-src 'nonce'; style-src 'nonce'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  ),
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

export const siteItems = async (get: Get, domain: string): Promise<readonly Item[]> => {
  const ask = (url: string): Promise<Response | undefined> =>
    get(url, { redirect: "manual", signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
  const [plain, app, login] = await Promise.all([
    ask(`http://${domain}/`),
    ask(`https://${domain}/`),
    ask(`https://${domain}/login`),
  ]);
  const html = app?.ok === true ? await app.text().catch(() => undefined) : undefined;
  const none = (response: Response | undefined): Reading =>
    unread(
      response === undefined
        ? `${domain} could not be reached.`
        : response.ok
          ? "Its page broke off."
          : `It answered ${response.status}.`,
    );

  return [
    {
      name: "Site: http:// goes on to https://",
      expected: `https://${domain}/`,
      actual:
        plain === undefined
          ? none(plain)
          : read(
              plain.status >= 300 && plain.status < 400
                ? plain.headers.get("Location")
                : `answers ${plain.status} itself`,
            ),
    },
    {
      // Only that they fit: whether the page is ours, no request to it can tell.
      name: "Site: the app's Content-Security-Policy fits its page",
      expected:
        html === undefined
          ? undefined
          : directives(cspHeaders(html).split("Content-Security-Policy: ")[1] ?? ""),
      actual:
        html === undefined
          ? none(app)
          : read(directives(app?.headers.get("Content-Security-Policy") ?? "")),
    },
    ...Object.entries(PAGE).map(([header, expected]): Item => {
      const value = login?.headers.get(header) ?? null;
      return {
        name: `Site: ${header} of the sign-in page`,
        expected,
        actual:
          login?.ok === true
            ? read(Array.isArray(expected) && value !== null ? directives(value) : value)
            : none(login),
      };
    }),
  ];
};
