import { createRootRouteWithContext, Link, useNavigate } from "@tanstack/react-router";
import { useContext, useEffect, useState } from "react";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/vault.css";
import "../styles/shell.css";
import type { VaultStart } from "../../adapters/vault-source.ts";
import { match, unreachable } from "../../lib/result/index.ts";
import type { AppRouterContext } from "../router.tsx";
import { VaultShell } from "../shell/vault-shell.tsx";
import { ThemeToggle } from "../theme/theme-toggle.tsx";
import { resetApp } from "../update/reset.ts";
import { UpdateBar } from "../update/update-bar.tsx";
import { UpdaterContext } from "../update/update-context.ts";
import { VersionPanel } from "../update/version-panel.tsx";
import { EmptyVault } from "../vault/empty-vault.tsx";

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
  const navigate = useNavigate();
  const [state, setState] = useState<VaultState>({ _tag: "Starting" });
  // Bumped on each switch, so nothing shown for the last vault carries over.
  const [generation, setGeneration] = useState(0);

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

  /** 開啟其他目錄: the new vault opens at `/`, since its notes are not the last one's. */
  const openOther = async () => {
    const picked = await vaultSource.open();
    match(picked, {
      Ok: async ({ value }) => {
        if (value._tag !== "Opened") return;
        await navigate({ to: "/" });
        setState({ _tag: "Ready", vault: value.vault });
        setGeneration((count) => count + 1);
      },
      // The picker could not open; the vault stays open.
      Err: () => undefined,
    });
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
      return <VaultShell key={generation} vault={state.vault} onOpenOther={() => void openOther()} />;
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
