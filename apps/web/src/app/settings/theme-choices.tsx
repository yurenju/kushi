import { useSyncExternalStore } from "react";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { chooseTheme, subscribeToTheme, type ThemeChoice, themeChoice } from "../theme/theme.ts";
import { SegmentedChoice } from "../shell/form-parts.tsx";
import { settingsMessages } from "./settings.messages.ts";

const CHOICES: readonly { readonly choice: ThemeChoice; readonly label: Message }[] = [
  { choice: "system", label: settingsMessages.themeSystem },
  { choice: "light", label: settingsMessages.themeLight },
  { choice: "dark", label: settingsMessages.themeDark },
];

/**
 * 外觀: 跟隨系統, 淺色 or 深色. A choice applies at once.
 */
export const ThemeChoices = (props: {
  /** The id of what names the setting. */
  readonly labelledBy: string;
}) => (
  <SegmentedChoice
    labelledBy={props.labelledBy}
    options={CHOICES.map(({ choice, label }) => ({ choice, label: t(label) }))}
    chosen={useSyncExternalStore(subscribeToTheme, themeChoice)}
    onChoose={chooseTheme}
  />
);
