import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { choosePointing, type Pointing, usePointing } from "../shell/touch-screen.ts";
import { SegmentedChoice } from "../shell/form-parts.tsx";
import { settingsMessages } from "./settings.messages.ts";

const CHOICES: readonly { readonly choice: Pointing; readonly label: Message }[] = [
  { choice: "auto", label: settingsMessages.pointingAuto },
  { choice: "touch", label: settingsMessages.pointingTouch },
  { choice: "mouse", label: settingsMessages.pointingMouse },
];

/** 操作方式: 自動, 觸控 or 滑鼠, drawn and chosen in as 外觀 (theme-choices.tsx). */
export const PointingChoices = (props: {
  /** The id of what names the setting. */
  readonly labelledBy: string;
}) => (
  <SegmentedChoice
    labelledBy={props.labelledBy}
    options={CHOICES.map(({ choice, label }) => ({ choice, label: t(label) }))}
    chosen={usePointing()}
    onChoose={choosePointing}
  />
);
