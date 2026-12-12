import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import { useContext, useEffect, useState } from "react";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/vault.css";
import type { VaultStart } from "../../adapters/vault-source.ts";
import { match, unreachable } from "../../lib/result/index.ts";
import type { AppRouterContext } from "../router.tsx";
import { ThemeToggle } from "../theme/theme-toggle.tsx";
import { resetApp } from "../update/reset.ts";
import { UpdateBar } from "../update/update-bar.tsx";
import { UpdaterContext } from "../update/update-context.ts";
import { VersionPanel } from "../update/version-panel.tsx";
import { EmptyVault } from "../vault/empty-vault.tsx";
import { FileTree } from "../vault/file-tree.tsx";
import { VaultContext } from "../vault/vault-context.ts";

const NotFound = () => (
  <>
    <h1>找不到這個頁面</h1>
    <p>
      <Link to="/">回到首頁</Link>
    </p>
  </>
);

const reloadPage = (): void => location.reload();

/** Until the source has answered, nothing is shown. */
type VaultState = VaultStart | { readonly _tag: "Starting" };

/** The writing screen once a vault is open, or EmptyVault until then. */
const Workspace = () => {
  const { vaultSource } = Route.useRouteContext();
  const [state, setState] = useState<VaultState>({ _tag: "Starting" });

  useEffect(() => {
    let live = true;
    void vaultSource.start().then((start) => {
      if (live) setState(start);
    });
    return () => {
      live = false;
    };
  }, [vaultSource]);

  const open = async () => {
    const opened = await vaultSource.open();
    match(opened, {
      Ok: ({ value }) => {
        if (value._tag === "Opened") setState({ _tag: "Ready", vault: value.vault });
      },
      // The picker could not open; the screen stays as it was, to try again.
      Err: () => undefined,
    });
  };

  const resume = async () => {
    const resumed = await vaultSource.resume();
    switch (resumed._tag) {
      case "Resumed":
        setState({ _tag: "Ready", vault: resumed.vault });
        return;
      // Refused: the screen stays as it was, to ask again.
      case "Denied":
        return;
      case "Gone":
        setState({ _tag: "NoVault" });
        return;
      default:
        unreachable(resumed);
    }
  };

  switch (state._tag) {
    case "Starting":
      return null;
    case "Unsupported":
      return <EmptyVault kind="unsupported" />;
    case "NoVault":
      return <EmptyVault kind="open" onOpen={() => void open()} />;
    case "NeedsPermission":
      return (
        <EmptyVault
          kind="resume"
          name={state.name}
          onResume={() => void resume()}
          onOpen={() => void open()}
        />
      );
    case "Ready":
      return (
        <VaultContext value={state.vault}>
          <div className="app-shell">
            <aside className="sidebar">
              <FileTree />
            </aside>
            <main className="app-main">
              <Outlet />
            </main>
          </div>
        </VaultContext>
      );
    default:
      return unreachable(state);
  }
};

const AppShell = () => {
  const updater = useContext(UpdaterContext);
  return (
    <>
      <Workspace />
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

export const Route = createRootRouteWithContext<AppRouterContext>()({
  component: AppShell,
  notFoundComponent: NotFound,
});
