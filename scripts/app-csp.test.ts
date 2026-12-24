import { describe, expect, test } from "vitest";
import { cspHeaders, inlineScriptHashes } from "./app-csp.ts";

// The example of https://developer.mozilla.org/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src
const HELLO = "alert('Hello, world.');";
const HELLO_HASH = "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='";

/** The Content-Security-Policy `headers` gives every path, by directive. */
const policyIn = (headers: string): ReadonlyMap<string, string> => {
  const [path, line, ...rest] = headers.trimEnd().split("\n");
  expect(path).toBe("/*");
  expect(rest).toEqual([]);
  const value = /^ {2}Content-Security-Policy: (.*)$/.exec(line ?? "")?.[1] ?? "";
  return new Map(
    value.split("; ").map((directive) => {
      const [name = "", ...sources] = directive.split(" ");
      return [name, sources.join(" ")] as const;
    }),
  );
};

describe("inlineScriptHashes", () => {
  test("hashes a script written in the page, as a CSP source", () => {
    expect(inlineScriptHashes(`<head><script>${HELLO}</script></head>`)).toEqual([HELLO_HASH]);
  });

  test("leaves out scripts loaded from a file", () => {
    expect(
      inlineScriptHashes('<script type="module" crossorigin src="/assets/index.js"></script>'),
    ).toEqual([]);
  });

  test("passes over a <script> that a comment only mentions", () => {
    expect(inlineScriptHashes(`<!-- a <script> of its own --><script>${HELLO}</script>`)).toEqual([
      HELLO_HASH,
    ]);
  });

  test("hashes line ends as the browser reads them, so a Windows checkout gives the same", () => {
    expect(inlineScriptHashes("<script>\r\n  a();\r\n</script>")).toEqual(
      inlineScriptHashes("<script>\n  a();\n</script>"),
    );
  });
});

describe("cspHeaders", () => {
  test("lets every page run the app's own files and its inline scripts, and nothing else", () => {
    const policy = policyIn(cspHeaders(`<script>${HELLO}</script>`));
    expect(policy.get("script-src")).toBe(`'self' ${HELLO_HASH}`);
    expect(policy.get("default-src")).toBe("'none'");
    for (const name of ["object-src", "base-uri", "form-action", "frame-ancestors"]) {
      expect(policy.get(name)).toBe("'none'");
    }
  });

  test("lets the app reach any Kushi server over https, and show images from the vault and the web", () => {
    const policy = policyIn(cspHeaders(""));
    expect(policy.get("connect-src")).toBe("'self' https: wss:");
    expect(policy.get("img-src")).toBe("'self' blob: data: http: https:");
    expect(policy.get("font-src")).toBe("'self' data:");
    expect(policy.get("style-src")).toBe("'self'");
    expect(policy.get("worker-src")).toBe("'self'");
    expect(policy.get("manifest-src")).toBe("'self'");
  });
});
