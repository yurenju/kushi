import { type ReactNode, useId } from "react";
import { OpenOutsideIcon } from "../icons.tsx";
import { runnable, useCommandActions } from "../shell/commands.ts";
import { offlineAccessLabel } from "../shell/offline-access-dialog.tsx";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { RunningVersion } from "../update/running-version.tsx";
import { accountPageAddress, useRemoteStatus } from "../vault/remote-status.ts";
import { useVault } from "../vault/vault-context.ts";
import { ThemeChoices } from "./theme-choices.tsx";
import "../styles/settings.css";

/**
 * The settings page (設定頁, Settings in docs/design-system.md): what this
 * device keeps for itself, the way to the server's account page, and the
 * version. A change applies at once. A vault on this computer has neither
 * 離線存取 nor a server.
 */
export const SettingsPage = () => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const ids = useId();
  const vault = useVault();
  const remote = useRemoteStatus(vault);
  const changeOfflineAccess = runnable(useCommandActions(), "offlineAccess");
  const themeName = `${ids}-theme`;
  const offlineName = `${ids}-offline`;
  const offlineValue = `${ids}-offline-value`;
  const offlineChange = `${ids}-offline-change`;
  return (
    <div className="settings-page">
      <h1 ref={heading}>設定</h1>
      <Section name="這台裝置" description="只影響這台裝置，不會同步。">
        <Row name="外觀" nameId={themeName}>
          <ThemeChoices labelledBy={themeName} />
        </Row>
        {remote !== undefined && (
          <Row
            name="離線存取"
            nameId={offlineName}
            description={`這台裝置為「${vault.name}」存下多少內容。`}
          >
            <button
              type="button"
              className="settings-box"
              aria-haspopup="dialog"
              aria-labelledby={`${offlineName} ${offlineValue} ${offlineChange}`}
              onClick={changeOfflineAccess}
            >
              <span id={offlineValue}>{offlineAccessLabel(remote.offlineAccess)}</span>
              <span id={offlineChange} className="settings-box-action">
                更改…
              </span>
            </button>
          </Row>
        )}
      </Section>
      {remote?.server !== undefined && (
        <Section name="Kushi 伺服器" description="在伺服器的網頁上管理。">
          <Row name="帳號" description="名稱、passkey、已授權的 app 和整合金鑰。">
            <a
              className="settings-box"
              href={accountPageAddress(remote.server)}
              target="_blank"
              rel="noopener noreferrer"
            >
              打開帳號頁
              <OpenOutsideIcon />
            </a>
          </Row>
        </Section>
      )}
      <Section name="關於">
        <Row name="版本">
          <div className="settings-version">
            <RunningVersion />
          </div>
        </Row>
      </Section>
    </div>
  );
};

/** Settings that go together: its name, whom they concern, and a row for each. */
const Section = (props: {
  readonly name: string;
  readonly description?: string;
  readonly children: ReactNode;
}) => {
  const name = useId();
  return (
    <section className="settings-section" aria-labelledby={name}>
      <header>
        <h2 id={name}>{props.name}</h2>
        {props.description !== undefined && <p>{props.description}</p>}
      </header>
      {props.children}
    </section>
  );
};

/** One setting: its name and what it does, and beside them, or under them, what changes it. */
const Row = (props: {
  readonly name: string;
  /** The name's id, for what changes it to be called by. */
  readonly nameId?: string;
  readonly description?: string;
  readonly children: ReactNode;
}) => (
  <div className="settings-row">
    <div>
      <h3 id={props.nameId}>{props.name}</h3>
      {props.description !== undefined && <p>{props.description}</p>}
    </div>
    <div>{props.children}</div>
  </div>
);
