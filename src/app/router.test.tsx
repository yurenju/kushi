import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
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
});

const editorIn = (container: HTMLElement): HTMLElement =>
  container.querySelector<HTMLElement>("[contenteditable]") ?? panic("no editor on the page");

describe("the root page", () => {
  test("is an editor holding the sample note", async () => {
    const editor = editorIn(await renderAt("/"));
    const lines = Array.from(editor.children, (line) => line.textContent);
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
    expect(style.fontFamily).toMatch(/^"IBM Plex Sans", "Noto Sans TC"/);
    expect(style.getPropertyValue("text-autospace")).toBe("normal");
    expect(style.getPropertyValue("text-spacing-trim")).toBe("normal");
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

  test("shows the short commit hash it was built from", async () => {
    const container = await renderAt("/");
    expect(container.querySelector("code")?.textContent).toMatch(/^[0-9a-f]{7}$/);
  });
});

test("shows a not-found page, not a blank one, for an unknown address", async () => {
  const container = await renderAt("/no/such/page");
  expect(container.querySelector("main h1")?.textContent).toBe("找不到這個頁面");
  expect(container.querySelector('main a[href="/"]')).not.toBeNull();
});
