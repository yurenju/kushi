import { useState } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { DailyNotesFolderDialog } from "../settings/daily-notes-folder-dialog.tsx";
import { offReason } from "../settings/off-reason.ts";
import { type SettingsOff, useVaultSettings } from "../settings/vault-settings.ts";
import { useToday } from "../tasks/use-today.ts";
import type { DailyNotePlace } from "./daily-note-place.ts";
import { useSaving } from "./saving-context.ts";
import { rich, t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { dailyNotesMessages } from "./daily-notes.messages.ts";

/** What there is to say of where a day's note would go; nothing for one that is there. */
export type PlaceToSay = Extract<DailyNotePlace, { _tag: "NotMade" | "NoFolder" | "SettingsOff" }>;

/** No folder to make the note in: asks for one. */
const NoFolder = (props: { readonly day: Day; readonly missing: string | undefined }) => {
  const { clock } = useSaving();
  const today = useToday(clock);
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      {props.missing !== undefined && (
        <p>{t(dailyNotesMessages.folderGone, { folder: props.missing })}</p>
      )}
      <p>
        {t(
          props.day === today
            ? dailyNotesMessages.chooseFolderToday
            : dailyNotesMessages.chooseFolderThatDay,
        )}
      </p>
      <button
        type="button"
        className="button"
        aria-haspopup="dialog"
        onClick={() => setChoosing(true)}
      >
        {t(dailyNotesMessages.chooseFolder)}
      </button>
      {choosing && <DailyNotesFolderDialog onEnd={() => setChoosing(false)} />}
    </>
  );
};

const CannotTell = (props: { readonly off: SettingsOff }) => {
  const settings = useVaultSettings();
  return (
    <div role="alert">
      <p>{offReason(props.off)}</p>
      {props.off._tag !== "NewerSettingsFile" && (
        <button type="button" className="button" onClick={() => void settings.read()}>
          {t(commonMessages.tryAgain)}
        </button>
      )}
    </div>
  );
};

/** Under the tasks of a day with no daily note: where the note will be, or what is in the way of making it. */
export const DayNotePlace = (props: {
  readonly day: Day;
  readonly place: PlaceToSay;
  /** The note is made: this keeps its place, unseen, so that the text being typed does not move. */
  readonly made?: boolean;
}) => {
  const { place } = props;
  return (
    <div className="day-note-place" data-made={props.made === true}>
      <div className="day-note-place-box" data-place={place._tag}>
        {place._tag === "NotMade" && (
          <p>{rich(dailyNotesMessages.notMadeYet, { path: <strong>{place.path}</strong> })}</p>
        )}
        {place._tag === "NoFolder" && <NoFolder day={props.day} missing={place.missing} />}
        {place._tag === "SettingsOff" && <CannotTell off={place.off} />}
      </div>
    </div>
  );
};
