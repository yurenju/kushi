import { useId, useSyncExternalStore } from "react";
import { chooseTheme, subscribeToTheme, type ThemeChoice, themeChoice } from "../theme/theme.ts";

const CHOICES: readonly { readonly choice: ThemeChoice; readonly label: string }[] = [
  { choice: "system", label: "跟隨系統" },
  { choice: "light", label: "淺色" },
  { choice: "dark", label: "深色" },
];

/**
 * 外觀: 跟隨系統, 淺色 or 深色, joined in one outline, the one chosen in ink.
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
          {label}
        </label>
      ))}
    </div>
  );
};
