import { describe, expect, it } from "vitest";
import { callbackUrl, readClientId, readSecret, secretsJson } from "./google-calendar.ts";

// Made up, in the shapes Google gives them.
const ID = "123456789012-abc123def456.apps.googleusercontent.com";
const SECRET = "GOCSPX-not_a-real-secret";

describe("callbackUrl", () => {
  it("is what the server asks Google to come back to, whatever the origin is written like", () => {
    expect(callbackUrl("https://notes.example.com")).toBe(
      "https://notes.example.com/auth/google/callback",
    );
    expect(callbackUrl("https://kushi.me.workers.dev/")).toBe(
      "https://kushi.me.workers.dev/auth/google/callback",
    );
  });

  it("is none for what is not the address of a server", () => {
    expect(callbackUrl("")).toBeUndefined();
    expect(callbackUrl("notes.example.com")).toBeUndefined();
  });
});

describe("readClientId", () => {
  it("takes an ID, without the spaces copied with it", () => {
    expect(readClientId(`  ${ID}\t`)).toEqual({ ok: true, value: ID });
  });

  it.each([
    ["", "client ID"],
    [SECRET, "secret"],
    ["123456789012", "apps.googleusercontent.com"],
    [`${ID} ${SECRET}`, "apps.googleusercontent.com"],
  ])("refuses %j, and says what it should look like", (input, hint) => {
    const read = readClientId(input);
    expect(read.ok).toBe(false);
    expect(read.ok ? "" : read.problem).toContain(hint);
  });
});

describe("readSecret", () => {
  it("takes a secret, without the spaces copied with it", () => {
    expect(readSecret(` ${SECRET}\r`)).toEqual({ ok: true, value: SECRET });
  });

  it.each(["", "  ", ID, "GOCSPX-one two"])("refuses %j", (input) => {
    expect(readSecret(input).ok).toBe(false);
  });

  it("never repeats what it got", () => {
    const read = readSecret("GOCSPX-one two");
    expect(JSON.stringify(read)).not.toContain("GOCSPX");
  });
});

it("gives wrangler both secrets at once, so the server never has half a client", () => {
  expect(JSON.parse(secretsJson(ID, SECRET))).toEqual({
    GOOGLE_CLIENT_ID: ID,
    GOOGLE_CLIENT_SECRET: SECRET,
  });
});
