import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { App } from "./App.tsx";

test("renders the app shell in a real browser", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  await act(async () => createRoot(container).render(<App />));
  expect(container.querySelector("main")?.textContent).toBe("Kushi");
});
