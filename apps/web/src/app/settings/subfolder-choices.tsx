import { useId } from "react";
import {
  DAILY_NOTES_SUBFOLDERS,
  type DailyNotesSubfolders,
  newDailyNote,
} from "@kushi/core/core/daily-notes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { settingsMessages } from "./settings.messages.ts";

const LABELS: Readonly<Record<DailyNotesSubfolders, Message>> = {
  none: settingsMessages.subfoldersNone,
  year: settingsMessages.subfoldersYear,
  month: settingsMessages.subfoldersMonth,
};

/**
 * 子目錄: the folders new daily notes go into, each choice with where the
 * note of `day` would go by it. A choice applies at once.
 */
export const SubfolderChoices = (props: {
  /** The id of what names the setting. */
  readonly labelledBy: string;
  /** The folder of the daily notes; without one, the examples begin below it. */
  readonly folder: NotePath | undefined;
  readonly day: Day;
  readonly chosen: DailyNotesSubfolders;
  readonly disabled: boolean;
  readonly onChoose: (subfolders: DailyNotesSubfolders) => void;
}) => {
  const ids = useId();
  return (
    <div className="settings-options" role="radiogroup" aria-labelledby={props.labelledBy}>
      {DAILY_NOTES_SUBFOLDERS.map((each) => (
        <label key={each} className="settings-option">
          <input
            type="radio"
            name={ids}
            checked={each === props.chosen}
            disabled={props.disabled}
            aria-labelledby={`${ids}-${each}`}
            aria-describedby={`${ids}-${each}-example`}
            onChange={() => props.onChoose(each)}
          />
          <span>
            <span id={`${ids}-${each}`}>{t(LABELS[each])}</span>
            <span id={`${ids}-${each}-example`} className="settings-option-example">
              {newDailyNote(props.day, props.folder, each)}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
};
