import { useId, useSyncExternalStore } from "react";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { chooseTheme, subscribeToTheme, type ThemeChoice, themeChoice } from "../theme/theme.ts";
import { settingsMessages } from "./settings.messages.ts";

const CHOICES: readonly { readonly choice: ThemeChoice; readonly label: Message }[] = [
  { choice: "system", label: settingsMessages.themeSystem },
  { choice: "light", label: settingsMessages.themeLight },
  { choice: "dark", label: settingsMessages.themeDark },
];

/**
 * 外觀: 跟隨系統, 淺色 or 深色, joined on one ground, the one chosen raised from it.
 * Radio buttons underneath, so the arrows choose; a choice applies at once.
 */
export const ThemeChoices = (props: {
  /** The id of what names the setting. */
  readonly labelledBy: string;
}) => {
  const name = useId();
  const chosen = useSyncExternalStore(subscribeToTheme, themeChoice);
  return (
    <div className="settings-choices" role="radiogroup" aria-labelledby={props.labelledBy}>
      {CHOICES.map(({ choice, label }) => (
        <label key={choice} className="settings-choice">
          <input
            type="radio"
            name={name}
            checked={choice === chosen}
            onChange={() => chooseTheme(choice)}
          />
          {t(label)}
        </label>
      ))}
    </div>
  );
};
