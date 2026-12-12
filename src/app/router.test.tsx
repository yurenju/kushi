import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fontFamilies, inChromium } from "../editor/view/testing.ts";
import { panic } from "../lib/result/index.ts";
import { createAppRouter } from "./router.tsx";
import { SAMPLE_NOTE } from "./sample-note.ts";

/** Renders the app at `path`, using an in-memory history instead of the real location. */
const renderAt = async (path: string): Promise<HTMLElement> => {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const container = document.createElement("div");
  document.body.append(container);
  await act(async () => {
    createRoot(container).render(<RouterProvider router={router} />);
    await router.load();
  });
  return container;
};

afterEach(() => {
  document.body.replaceChildren();
  delete document.documentElement.dataset["theme"];
  localStorage.clear();
});

const editorIn = (container: HTMLElement): HTMLElement =>
  container.querySelector<HTMLElement>("[contenteditable]") ?? panic("no editor on the page");

describe("the root page", () => {
  test("is an editor holding the sample note", async () => {
    const editor = editorIn(await renderAt("/"));
    const lines = Array.from(editor.querySelectorAll(".kushi-line"), (line) => line.textContent);
    expect(lines.join("\n")).toBe(SAMPLE_NOTE);
  });

  test("starts from the sample note again on every load", async () => {
    const first = editorIn(await renderAt("/"));
    await userEvent.click(first.firstElementChild ?? panic("the editor has no lines"));
    await userEvent.keyboard("edited");
    expect(first.firstElementChild?.textContent).not.toBe(SAMPLE_NOTE.split("\n")[0]);
    document.body.replaceChildren();
    const second = editorIn(await renderAt("/"));
    expect(second.firstElementChild?.textContent).toBe(SAMPLE_NOTE.split("\n")[0]);
  });

  test("lays the text column out with the default note typography", async () => {
    await page.viewport(1280, 800);
    const editor = editorIn(await renderAt("/"));
    const style = getComputedStyle(editor);
    expect(style.fontSize).toBe("17px");
    expect(style.lineHeight).toBe(`${17 * 1.8}px`);
    expect(fontFamilies(style).slice(0, 2)).toEqual(["IBM Plex Sans", "Noto Sans TC"]);
    expect(style.getPropertyValue("text-autospace")).toBe("normal");
    // Firefox has no text-spacing-trim yet, so there it reads as unset.
    const trimSupported = inChromium || CSS.supports("text-spacing-trim: normal");
    expect(style.getPropertyValue("text-spacing-trim")).toBe(trimSupported ? "normal" : "");
    // measure: 36 characters of 17px.
    expect(editor.getBoundingClientRect().width).toBeCloseTo(36 * 17, 0);
  });

  test.each([
    ["light", "rgb(43, 42, 39)", "rgb(246, 245, 242)"],
    ["dark", "rgb(222, 220, 215)", "rgb(23, 24, 27)"],
  ])("uses the %s ink and paper colours", async (theme, ink, paper) => {
    document.documentElement.dataset["theme"] = theme;
    const editor = editorIn(await renderAt("/"));
    expect(getComputedStyle(editor).color).toBe(ink);
    expect(getComputedStyle(document.body).backgroundColor).toBe(paper);
  });

  test("shows the short commit hash it was built from, as the button to the version panel", async () => {
    await renderAt("/");
    await expect.element(page.getByRole("button", { name: /^[0-9a-f]{7}$/ })).toBeVisible();
  });
});

describe("the theme toggle", () => {
  const LIGHT_PAPER = "rgb(246, 245, 242)";
  const DARK_PAPER = "rgb(23, 24, 27)";

  // Headless Chromium reports a light system theme; these tests start from it.
  const expectSystemLight = () =>
    expect(matchMedia("(prefers-color-scheme: dark)").matches).toBe(false);

  const toggleIn = (container: HTMLElement): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>('button[aria-label="深色"]') ??
    panic("no theme toggle on the page");

  test("follows the system theme until clicked, then switches to the other one", async () => {
    expectSystemLight();
    const toggle = toggleIn(await renderAt("/"));
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(getComputedStyle(document.body).backgroundColor).toBe(LIGHT_PAPER);

    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(getComputedStyle(document.body).backgroundColor).toBe(DARK_PAPER);
    expect(localStorage.getItem("kushi-theme")).toBe("dark");
  });

  test("switching back to the system's theme follows the system again", async () => {
    expectSystemLight();
    const toggle = toggleIn(await renderAt("/"));
    await userEvent.click(toggle);
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(getComputedStyle(document.body).backgroundColor).toBe(LIGHT_PAPER);
    expect(document.documentElement.dataset["theme"]).toBeUndefined();
    expect(localStorage.getItem("kushi-theme")).toBeNull();
  });

  test("shows the theme already chosen before the page loaded as pressed", async () => {
    // What index.html's inline script does with a stored choice, before first paint.
    document.documentElement.dataset["theme"] = "dark";
    const toggle = toggleIn(await renderAt("/"));
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(toggle);
    expect(getComputedStyle(document.body).backgroundColor).toBe(LIGHT_PAPER);
  });

  test("still switches when storage is unavailable", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      // oxlint-disable-next-line kushi/no-throw -- simulates blocked site data
      throw new DOMException("blocked", "SecurityError");
    });
    try {
      const toggle = toggleIn(await renderAt("/"));
      await userEvent.click(toggle);
      expect(getComputedStyle(document.body).backgroundColor).toBe(DARK_PAPER);
    } finally {
      setItem.mockRestore();
    }
  });

  test("works from the keyboard", async () => {
    const toggle = toggleIn(await renderAt("/"));
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await userEvent.keyboard(" ");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  test("leaves the caret in the editor, so typing carries on where it was", async () => {
    const container = await renderAt("/");
    const editor = editorIn(container);
    await userEvent.click(editor.firstElementChild ?? panic("the editor has no lines"));
    await userEvent.keyboard("{Home}ab");
    await userEvent.click(toggleIn(container));
    await userEvent.keyboard("cd");
    expect(editor.firstElementChild?.textContent).toContain("abcd");
  });
});

test("shows a not-found page, not a blank one, for an unknown address", async () => {
  const container = await renderAt("/no/such/page");
  expect(container.querySelector("main h1")?.textContent).toBe("找不到這個頁面");
  expect(container.querySelector('main a[href="/"]')).not.toBeNull();
});
