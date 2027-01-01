import { useId } from "react";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { OpenOutsideIcon } from "../icons.tsx";
import { LanguageRow } from "../language/language-row.tsx";
import { runnable, useCommandActions } from "../shell/commands.ts";
import { offlineAccessLabel } from "../shell/offline-access-dialog.tsx";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { RunningVersion } from "../update/running-version.tsx";
import { accountPageAddress, useRemoteStatus } from "../vault/remote-status.ts";
import { useVault } from "../vault/vault-context.ts";
import { DailyNotesSection } from "./daily-notes-section.tsx";
import { ImagesSection } from "./images-section.tsx";
import { PointingChoices } from "./pointing-choices.tsx";
import { PublishingSection } from "./publishing-section.tsx";
import { Row, Section } from "./setting-rows.tsx";
import { settingsMessages } from "./settings.messages.ts";
import { SignOutRow } from "./sign-out.tsx";
import { TaskFoldersSection } from "./task-folders-section.tsx";
import { ThemeChoices } from "./theme-choices.tsx";
import { WeekStartSection } from "./week-start-section.tsx";
import "../styles/settings.css";

/**
 * The settings page (設定頁, Settings in docs/design-system.md): what goes
 * with the vault, what this device keeps for itself, the way to the server's account page, signing
 * out of it, and the version. A change applies at once. A vault on this computer has neither
 * 離線存取 nor a server.
 */
export const SettingsPage = () => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const ids = useId();
  const vault = useVault();
  const remote = useRemoteStatus(vault);
  const changeOfflineAccess = runnable(useCommandActions(), "offlineAccess");
  const themeName = `${ids}-theme`;
  const pointingName = `${ids}-pointing`;
  const offlineName = `${ids}-offline`;
  const offlineValue = `${ids}-offline-value`;
  const offlineChange = `${ids}-offline-change`;
  return (
    <div className="settings-page">
      <h1 ref={heading}>{t(settingsMessages.title)}</h1>
      <DailyNotesSection />
      <TaskFoldersSection />
      <PublishingSection />
      <ImagesSection />
      <WeekStartSection />
      <Section
        name={t(settingsMessages.thisDevice)}
        description={t(settingsMessages.thisDeviceAbout)}
      >
        <Row name={t(settingsMessages.theme)} nameId={themeName}>
          <ThemeChoices labelledBy={themeName} />
        </Row>
        <Row
          name={t(settingsMessages.pointing)}
          nameId={pointingName}
          description={t(settingsMessages.pointingAbout)}
        >
          <PointingChoices labelledBy={pointingName} />
        </Row>
        <LanguageRow />
        {remote !== undefined && (
          <Row
            name={t(settingsMessages.offlineAccess)}
            nameId={offlineName}
            description={t(settingsMessages.offlineAccessAbout, { vault: vault.name })}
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
                {t(commonMessages.change)}
              </span>
            </button>
          </Row>
        )}
      </Section>
      {remote?.server !== undefined && (
        <Section name={t(settingsMessages.server)}>
          <Row name={t(settingsMessages.account)} description={t(settingsMessages.accountAbout)}>
            <a
              className="settings-box"
              href={accountPageAddress(remote.server)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t(settingsMessages.openAccount)}
              <OpenOutsideIcon />
            </a>
          </Row>
          <SignOutRow remote={remote} server={remote.server} />
        </Section>
      )}
      <Section name={t(settingsMessages.about)}>
        <Row name={t(settingsMessages.version)}>
          <div className="settings-version">
            <RunningVersion />
          </div>
        </Row>
      </Section>
    </div>
  );
};
