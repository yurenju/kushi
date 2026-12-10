import { fromPromise } from "../../lib/result/index.ts";
import type { ServiceWorkerPort } from "./updater.ts";

/**
 * The real service worker, through vite-plugin-pwa's `virtual:pwa-register`
 * in prompt mode: a new version waits until `activateWaiting`, then the page
 * reloads once it takes over. The module is loaded on `register`, so dev
 * builds, which have no service worker, never pull it in.
 */
export const pwaServiceWorker = (): ServiceWorkerPort => {
  let registration: ServiceWorkerRegistration | undefined;
  let activate: (() => Promise<void>) | undefined;
  return {
    register: ({ onWaiting }) => {
      void import("virtual:pwa-register").then(({ registerSW }) => {
        activate = registerSW({
          immediate: true,
          onNeedRefresh: onWaiting,
          onRegisteredSW: (_url, registered) => {
            registration = registered;
          },
        });
      });
    },
    checkForUpdate: async () => {
      if (registration === undefined) return;
      // Offline, or the server is down: there is nothing newer to find now.
      await fromPromise(registration.update(), () => undefined);
    },
    activateWaiting: () => void activate?.(),
  };
};
