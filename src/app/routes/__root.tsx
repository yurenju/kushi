import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import { useContext, useEffect, useState } from "react";
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/vault.css";
import "../styles/notice.css";
import type { VaultStart } from "../../adapters/vault-source.ts";
import { type AutosaveGroup, type Clock, createAutosaveGroup } from "../../core/saving/index.ts";
import type { Vault } from "../../core/vault/index.ts";
import { match, unreachable } from "../../lib/result/index.ts";
import type { AppRouterContext } from "../router.tsx";
import { ThemeToggle } from "../theme/theme-toggle.tsx";
import { resetApp } from "../update/reset.ts";
import { UpdateBar } from "../update/update-bar.tsx";
import { UpdaterContext } from "../update/update-context.ts";
import { VersionPanel } from "../update/version-panel.tsx";
import { NoticeArea } from "../notice/notice-area.tsx";
import { createNotices, type Notices, NoticesContext } from "../notice/notices.ts";
import { EmptyVault } from "../vault/empty-vault.tsx";
import { FileTree } from "../vault/file-tree.tsx";
import { SavingContext } from "../vault/saving-context.ts";
import { createTreeListing, type TreeListing, TreeListingContext } from "../vault/tree-listing.ts";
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

/** An open vault, with the autosaves of its open notes and the notices about them. */
type OpenVault = {
  readonly _tag: "Ready";
  readonly vault: Vault;
  readonly autosaves: AutosaveGroup;
  readonly notices: Notices;
  readonly treeListing: TreeListing;
};

/** Until the source has answered, nothing is shown. */
type VaultState =
  | Exclude<VaultStart, { readonly _tag: "Ready" }>
  | OpenVault
  | { readonly _tag: "Starting" };

const openVault = (vault: Vault, clock: Clock): OpenVault => ({
  _tag: "Ready",
  vault,
  autosaves: createAutosaveGroup(),
  notices: createNotices(clock),
  treeListing: createTreeListing(),
});

/**
 * Writes the open vault's notes at once when the page is hidden, and has
 * the browser confirm leaving while a change is not written.
 */
const useSaveOnLeaving = (autosaves: AutosaveGroup | undefined) => {
  useEffect(() => {
    if (autosaves === undefined) return undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") void autosaves.flush();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (autosaves.pending()) event.preventDefault();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [autosaves]);
};

/** The writing screen once a vault is open, or EmptyVault until then. */
const Workspace = () => {
  const { vaultSource, clock } = Route.useRouteContext();
  const [state, setState] = useState<VaultState>({ _tag: "Starting" });
  const autosaves = state._tag === "Ready" ? state.autosaves : undefined;
  useSaveOnLeaving(autosaves);

  useEffect(() => {
    let live = true;
    void vaultSource.start().then((start) => {
      if (live) setState(start._tag === "Ready" ? openVault(start.vault, clock) : start);
    });
    return () => {
      live = false;
    };
  }, [vaultSource, clock]);

  /** Switches to `vault`, once every change in the vault open now is written. */
  const switchTo = async (vault: Vault) => {
    await autosaves?.flush();
    setState(openVault(vault, clock));
  };

  const open = async () => {
    const opened = await vaultSource.open();
    await match(opened, {
      Ok: async ({ value }) => {
        if (value._tag === "Opened") await switchTo(value.vault);
      },
      // The picker could not open; the screen stays as it was, to try again.
      Err: async () => undefined,
    });
  };

  const resume = async () => {
    const resumed = await vaultSource.resume();
    switch (resumed._tag) {
      case "Resumed":
        setState(openVault(resumed.vault, clock));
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
          <SavingContext value={{ autosaves: state.autosaves, clock }}>
            <NoticesContext value={state.notices}>
              <TreeListingContext value={state.treeListing}>
                <div className="app-shell">
                  <aside className="sidebar">
                    <FileTree />
                  </aside>
                  <main className="app-main">
                    <Outlet />
                  </main>
                </div>
                {/* Immersion comes with the top bar (#61); until then, never immersed. */}
                <NoticeArea notices={state.notices} immersed={false} />
              </TreeListingContext>
            </NoticesContext>
          </SavingContext>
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
