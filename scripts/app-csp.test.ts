import { describe, expect, test } from "vitest";
import { cspHeaders, inlineScriptHashes } from "./app-csp.ts";

// The example of https://developer.mozilla.org/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src
const HELLO = "alert('Hello, world.');";
const HELLO_HASH = "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='";

/** The Content-Security-Policy `rule` of a `_headers` file sets, by directive. */
const policyIn = (rule: string | undefined): ReadonlyMap<string, string> => {
  const value = /^ {2}Content-Security-Policy: (.*)$/m.exec(rule ?? "")?.[1] ?? "";
  return new Map(
    value.split("; ").map((directive) => {
      const [name = "", ...sources] = directive.split(" ");
      return [name, sources.join(" ")] as const;
    }),
  );
};

/** What `headers` gives each path pattern, in their order. */
const rulesIn = (headers: string): readonly string[] => headers.trimEnd().split("\n\n");

/** The policy of every page. */
const pagePolicy = (headers: string): ReadonlyMap<string, string> => {
  const [everything] = rulesIn(headers);
  expect(everything?.split("\n")[0]).toBe("/*");
  return policyIn(everything);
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
    const policy = pagePolicy(cspHeaders(`<script>${HELLO}</script>`));
    expect(policy.get("script-src")).toBe(`'self' ${HELLO_HASH}`);
    expect(policy.get("default-src")).toBe("'none'");
    for (const name of ["object-src", "base-uri", "form-action", "frame-ancestors"]) {
      expect(policy.get(name)).toBe("'none'");
    }
  });

  test("lets the app reach any Kushi server over https, and show images from the vault and the web", () => {
    const policy = pagePolicy(cspHeaders(""));
    expect(policy.get("connect-src")).toBe("'self' https: wss:");
    expect(policy.get("img-src")).toBe("'self' blob: data: http: https:");
    expect(policy.get("font-src")).toBe("'self' data:");
    expect(policy.get("style-src")).toBe("'self'");
    expect(policy.get("worker-src")).toBe("'self'");
    expect(policy.get("manifest-src")).toBe("'self'");
  });

  test("turns on Trusted Types, and lets no policy but the app's own be made", () => {
    const policy = pagePolicy(cspHeaders(""));
    expect(policy.get("require-trusted-types-for")).toBe("'script'");
    expect(policy.get("trusted-types")).toBe("default");
  });

  test("gives the service worker the same without Trusted Types, in place of the page's", () => {
    const headers = cspHeaders(`<script>${HELLO}</script>`);
    const [, worker, ...rest] = rulesIn(headers);
    expect(rest).toEqual([]);
    // Without the line that takes the page's policy away, both would apply.
    expect(worker?.split("\n").slice(0, 2)).toEqual(["/sw.js", "  ! Content-Security-Policy"]);
    const expected = new Map(pagePolicy(headers));
    expected.delete("require-trusted-types-for");
    expected.delete("trusted-types");
    expect(policyIn(worker)).toEqual(expected);
  });
});
