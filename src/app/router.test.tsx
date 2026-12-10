import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { createAppRouter } from "./router.tsx";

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

test("renders the app shell at the root", async () => {
  const container = await renderAt("/");
  expect(container.querySelector("main h1")?.textContent).toBe("Kushi");
});

test("shows the short commit hash it was built from", async () => {
  const container = await renderAt("/");
  expect(container.querySelector("main code")?.textContent).toMatch(/^[0-9a-f]{7}$/);
});

test("shows a not-found page, not a blank one, for an unknown address", async () => {
  const container = await renderAt("/no/such/page");
  expect(container.querySelector("main h1")?.textContent).toBe("找不到這個頁面");
  expect(container.querySelector('main a[href="/"]')).not.toBeNull();
});
