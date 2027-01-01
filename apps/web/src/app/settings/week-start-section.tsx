import { useId } from "react";
import type { WeekStartsOn } from "@kushi/core/core/tasks/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { SegmentedChoice } from "../shell/form-parts.tsx";
import { Row, Section } from "./setting-rows.tsx";
import { settingsMessages } from "./settings.messages.ts";
import { useSettingsShown, useVaultSettings } from "./vault-settings.ts";

const CHOICES: readonly { readonly choice: WeekStartsOn; readonly label: Message }[] = [
  { choice: "sunday", label: settingsMessages.weekFromSunday },
  { choice: "monday", label: settingsMessages.weekFromMonday },
];

/**
 * 日、週、月 on the settings page: the day weeks start on (一週從哪天開始).
 * It goes with the vault. A choice applies at once.
 */
export const WeekStartSection = () => {
  const settings = useVaultSettings();
  const { weekStartsOn, off } = useSettingsShown();
  const nameId = useId();
  return (
    <Section name={t(settingsMessages.dayViews)} description={t(settingsMessages.goesWithVault)}>
      <Row name={t(settingsMessages.weekStart)} nameId={nameId}>
        <SegmentedChoice
          labelledBy={nameId}
          options={CHOICES.map(({ choice, label }) => ({ choice, label: t(label) }))}
          chosen={weekStartsOn}
          disabled={off !== undefined}
          onChoose={(chosen) => void settings.setWeekStartsOn(chosen)}
        />
      </Row>
    </Section>
  );
};
