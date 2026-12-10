import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { App } from "./App.tsx";

const render = async (): Promise<HTMLElement> => {
  const container = document.createElement("div");
  document.body.append(container);
  await act(async () => createRoot(container).render(<App />));
  return container;
};

test("renders the app shell in a real browser", async () => {
  const container = await render();
  expect(container.querySelector("main h1")?.textContent).toBe("Kushi");
});

test("shows the short commit hash it was built from", async () => {
  const container = await render();
  expect(container.querySelector("main code")?.textContent).toMatch(/^[0-9a-f]{7}$/);
});
