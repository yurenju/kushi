import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createAppRouter } from "./app/router.tsx";
import { fetchDeployedCommit } from "./app/update/deployed-version.ts";
import { pwaServiceWorker } from "./app/update/pwa-service-worker.ts";
import { UpdaterContext } from "./app/update/update-context.ts";
import { createUpdater } from "./app/update/updater.ts";
import { watchForUpdates } from "./app/update/watch.ts";
import { panic } from "./lib/result/index.ts";

const root = document.querySelector("#root") ?? panic("index.html has no #root element");

// `pnpm dev` has no service worker, so nothing to update.
const updater = import.meta.env.PROD
  ? createUpdater({
      currentCommit: import.meta.env.VITE_COMMIT_SHORT,
      serviceWorker: pwaServiceWorker(),
      fetchLatestCommit: fetchDeployedCommit,
    })
  : undefined;
if (updater !== undefined) watchForUpdates(updater.check);

createRoot(root).render(
  <StrictMode>
    <UpdaterContext value={updater}>
      <RouterProvider router={createAppRouter()} />
    </UpdaterContext>
  </StrictMode>,
);
