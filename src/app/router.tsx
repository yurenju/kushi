import { createRouter, type RouterHistory } from "@tanstack/react-router";
import type { VaultSource } from "../adapters/vault-source.ts";
import { routeTree } from "./routeTree.gen.ts";

/** What every route can reach: how the app gets its vault. */
export type AppRouterContext = {
  readonly vaultSource: VaultSource;
};

/**
 * The app's router. Without a history it uses the browser's location;
 * tests pass `createMemoryHistory` so they never touch `window.location`,
 * and a fake vault source so they never open a real folder.
 */
export const createAppRouter = (options: {
  readonly vaultSource: VaultSource;
  readonly history?: RouterHistory;
}) =>
  createRouter({
    routeTree,
    context: { vaultSource: options.vaultSource },
    ...(options.history === undefined ? {} : { history: options.history }),
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
