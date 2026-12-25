import { useId } from "react";
import { choosePointing, type Pointing, usePointing } from "../shell/touch-screen.ts";

const CHOICES: readonly { readonly choice: Pointing; readonly label: string }[] = [
  { choice: "auto", label: "自動" },
  { choice: "touch", label: "觸控" },
  { choice: "mouse", label: "滑鼠" },
];

/** 操作方式: 自動, 觸控 or 滑鼠, drawn and chosen in as 外觀 (theme-choices.tsx). */
export const PointingChoices = (props: {
  /** The id of what names the setting. */
  readonly labelledBy: string;
}) => {
  const name = useId();
  const chosen = usePointing();
  return (
    <div className="settings-choices" role="radiogroup" aria-labelledby={props.labelledBy}>
      {CHOICES.map(({ choice, label }) => (
        <label key={choice} className="settings-choice">
          <input
            type="radio"
            name={name}
            checked={choice === chosen}
            onChange={() => choosePointing(choice)}
          />
          {label}
        </label>
      ))}
    </div>
  );
};
