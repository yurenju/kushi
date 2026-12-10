import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import { useContext } from "react";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import { ThemeToggle } from "../theme/theme-toggle.tsx";
import { resetApp } from "../update/reset.ts";
import { UpdateBar } from "../update/update-bar.tsx";
import { UpdaterContext } from "../update/update-context.ts";
import { VersionPanel } from "../update/version-panel.tsx";

const NotFound = () => (
  <>
    <h1>找不到這個頁面</h1>
    <p>
      <Link to="/">回到首頁</Link>
    </p>
  </>
);

const reloadPage = (): void => location.reload();

const AppShell = () => {
  const updater = useContext(UpdaterContext);
  return (
    <>
      <main>
        <Outlet />
      </main>
      {updater !== undefined && <UpdateBar updater={updater} />}
      <footer className="page-corner">
        <ThemeToggle />
        <VersionPanel
          commit={import.meta.env.VITE_COMMIT_SHORT}
          updater={updater}
          reset={() => resetApp(reloadPage)}
        />
      </footer>
    </>
  );
};

export const Route = createRootRoute({
  component: AppShell,
  notFoundComponent: NotFound,
});
