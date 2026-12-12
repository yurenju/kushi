import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { VaultSource } from "../adapters/vault-source.ts";
import type { Clock } from "../core/saving/index.ts";
import { createAppRouter } from "./router.tsx";

const mounted = new Set<Root>();

/**
 * Unmounts every app `renderApp` rendered, so none of them still listens to
 * the window (beforeunload, focus) in the next test.
 */
export const unmountApps = (): void => {
  act(() => {
    for (const root of mounted) root.unmount();
  });
  mounted.clear();
};

/**
 * Renders the whole app at `path` with `vaultSource`, on an in-memory
 * history instead of the real location (docs/agents/testing.md). Pass a
 * `clock` (`createManualClock`) to control when autosave writes.
 */
export const renderApp = async (
  path: string,
  vaultSource: VaultSource,
  options: { readonly clock?: Clock } = {},
) => {
  const router = createAppRouter({
    history: createMemoryHistory({ initialEntries: [path] }),
    vaultSource,
    ...options,
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted.add(root);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await router.load();
  });
  return { container, router };
};

/** The address the app is at, decoded, as the address bar shows it. */
export const addressOf = (router: ReturnType<typeof createAppRouter>): string =>
  decodeURIComponent(router.state.location.pathname);
