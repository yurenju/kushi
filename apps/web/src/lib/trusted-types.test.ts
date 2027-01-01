// In a browser, as only one can refuse what the policy does not take.
import { afterEach, describe, expect, test } from "vitest";
import { allowAppScripts, appScriptUrl } from "./trusted-types.ts";

const PAGE = "https://kushi.test/note/a.md";

describe("appScriptUrl", () => {
  test.each([
    ["/sw.js", "https://kushi.test/sw.js"],
    ["https://kushi.test/assets/worker-a1.js", "https://kushi.test/assets/worker-a1.js"],
    ["worker.js", "https://kushi.test/note/worker.js"],
  ])("takes %s, which the app's own site has", (url, whole) => {
    expect(appScriptUrl(url, PAGE)).toBe(whole);
  });

  test.each([
    "https://evil.test/a.js",
    "//evil.test/a.js",
    "http://kushi.test/a.js",
    "https://kushi.test:8443/a.js",
    "https://kushi.test.evil.test/a.js",
    "https://kushi.test@evil.test/a.js",
    "data:text/javascript,alert(1)",
    "javascript:alert(1)",
    // Made by the page itself, so of its origin, but what is in it can be anything.
    "blob:https://kushi.test/0f5c1b7e-8a43-4a51-9f0b-1f4f3f1c2d3e",
    "https://",
  ])("refuses %s", (url) => {
    expect(appScriptUrl(url, PAGE)).toBeNull();
  });
});

test("a browser without Trusted Types goes on as before", () => {
  expect(() => allowAppScripts({ location: { href: PAGE } })).not.toThrow();
});

// A frame with the two directives of the app's policy (scripts/app-csp.ts):
// the tests' own page has none, and neither does `pnpm dev`.
describe.runIf("trustedTypes" in globalThis)("under the app's policy", () => {
  afterEach(() => document.querySelector("iframe")?.remove());

  const openFrame = async (): Promise<Window & typeof globalThis> => {
    const frame = document.createElement("iframe");
    frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'; trusted-types default">`;
    const loaded = new Promise((resolve) => frame.addEventListener("load", resolve));
    document.body.append(frame);
    await loaded;
    // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- the window of a frame of the same origin has the globals of any window
    return frame.contentWindow as Window & typeof globalThis;
  };

  /** The frame's own address is about:srcdoc; the app's is the page's. */
  const allowIn = (frame: Window & typeof globalThis): void =>
    allowAppScripts({ trustedTypes: frame.trustedTypes, location });

  test("a string is no HTML and no code", async () => {
    const frame = await openFrame();
    allowIn(frame);
    const element = frame.document.createElement("div");
    expect(() => {
      element.innerHTML = "<b>bold</b>";
    }).toThrow(frame.TypeError);
    expect(element.childNodes).toHaveLength(0);
    expect(() => {
      frame.document.createElement("script").text = "alert(1)";
    }).toThrow(frame.TypeError);
  });

  test("a worker starts from the app's own site only", async () => {
    const frame = await openFrame();
    const start = (url: string) => new frame.Worker(url).terminate();
    const own = new URL("/worker.js", location.href).href;
    expect(() => start(own)).toThrow(frame.TypeError);
    allowIn(frame);
    expect(() => start(own)).not.toThrow();
    expect(() => start("data:text/javascript,1")).toThrow(frame.TypeError);
  });

  test("nobody else can make a policy", async () => {
    const frame = await openFrame();
    allowIn(frame);
    expect(() => allowIn(frame)).toThrow(frame.TypeError);
  });
});
