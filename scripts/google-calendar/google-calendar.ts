// What the wizards' Google Calendar steps (scripts/google-calendar.sh) decide:
// the address to register at Google, and whether what was pasted can be a
// client ID or a secret.

export type Read =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly problem: string };

/** The server's CALLBACK_PATH (apps/server/src/google/api.ts) at `origin`. */
export const callbackUrl = (origin: string): string | undefined =>
  URL.canParse(origin) ? new URL("/auth/google/callback", origin).href : undefined;

const refused = (problem: string): Read => ({ ok: false, problem });

export const readClientId = (input: string): Read => {
  const value = input.trim();
  if (value === "") return refused("沒有貼上 client ID。");
  if (value.startsWith("GOCSPX-")) return refused("這看起來是 secret，這裡要貼的是 client ID。");
  return /^[\w-]+\.apps\.googleusercontent\.com$/.test(value)
    ? { ok: true, value }
    : refused("這不像 client ID，它的結尾是 .apps.googleusercontent.com。");
};

/** A problem never repeats the input: the wizard prints it. */
export const readSecret = (input: string): Read => {
  const value = input.trim();
  if (value === "") return refused("沒有貼上 client secret。");
  if (value.endsWith(".apps.googleusercontent.com")) {
    return refused("這看起來是 client ID，這裡要貼的是 secret。");
  }
  return /\s/.test(value) ? refused("secret 中間不會有空白，重新複製一次。") : { ok: true, value };
};

/** What `wrangler secret bulk` reads: both in one deployment. */
export const secretsJson = (id: string, secret: string): string =>
  JSON.stringify({ GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret });
