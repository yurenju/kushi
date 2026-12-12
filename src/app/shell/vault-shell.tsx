import { Outlet } from "@tanstack/react-router";
import { useRef } from "react";
import type { Vault } from "../../core/vault/index.ts";
import { NoticeArea } from "../notice/notice-area.tsx";
import type { Notices } from "../notice/notices.ts";
import { FileTree } from "../vault/file-tree.tsx";
import { VaultContext } from "../vault/vault-context.ts";
import { Breadcrumb } from "./breadcrumb.tsx";
import { useImmersion } from "./immersion.ts";
import { MoreMenu } from "./more-menu.tsx";
import { useSidebarShortcut } from "./shortcuts.ts";
import { useSidebarOpen } from "./sidebar-open.ts";

/**
 * The writing screen with a vault open (AppShell in docs/design-system.md):
 * the top bar, the sidebar that opens and closes, and the main area.
 */
export const VaultShell = (props: {
  readonly vault: Vault;
  /** Asks for another folder and opens it as the vault, from 開啟其他目錄. */
  readonly onOpenOther: () => void;
  /** The vault's notices, shown in the bottom right; only danger ones while immersed. */
  readonly notices: Notices;
}) => {
  const [sidebarOpen, toggleSidebar] = useSidebarOpen();
  useSidebarShortcut(toggleSidebar);
  const main = useRef<HTMLElement>(null);
  const [immersed, reveal] = useImmersion(main);
  return (
    <VaultContext value={props.vault}>
      <div className="app-shell" data-sidebar={sidebarOpen ? "open" : "closed"}>
        <header className="top-bar" data-immersed={immersed} onFocus={reveal}>
          <button
            type="button"
            className="top-bar-button"
            aria-label="側欄"
            aria-expanded={sidebarOpen}
            onClick={toggleSidebar}
          >
            <SidebarIcon />
          </button>
          <Breadcrumb />
          <MoreMenu onOpenOther={props.onOpenOther} />
        </header>
        <aside className="sidebar" hidden={!sidebarOpen}>
          <FileTree />
        </aside>
        <main ref={main} className="app-main">
          <Outlet />
        </main>
      </div>
      <NoticeArea notices={props.notices} immersed={immersed} />
    </VaultContext>
  );
};

/** ☰: three lines, 16px, 1.5 stroke with round caps (Icons in docs/design-system.md). */
const SidebarIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);
