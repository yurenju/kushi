import { type ComponentType, type ReactNode, useId, useRef, useState } from "react";
import { useSettingsShown } from "./vault-settings.ts";

/**
 * A folder or a note of the vault set in the settings (Settings in
 * docs/design-system.md): a box with it that opens the dialog to choose
 * another, what is wrong with it below, and a button to let go of it.
 */
export const PathSetting = (props: {
  /** The id of the setting's name, for the box to be called by. */
  readonly nameId: string;
  readonly icon: ReactNode;
  /** What is set, or what is said while nothing is. */
  readonly value: ReactNode;
  readonly isSet: boolean;
  /** Said when what is set is not in the vault. */
  readonly missing: string | undefined;
  /** Why it cannot be read or changed, and what tries that again, if anything can. */
  readonly unreadable?:
    | { readonly reason: string; readonly onRetry: (() => void) | undefined }
    | undefined;
  /** The dialog to choose from, which opens as it mounts. */
  readonly dialog: ComponentType<{ readonly onEnd: () => void }>;
  /** What the button that lets go of it says. */
  readonly letGo: string;
  readonly onLetGo: () => void;
}) => {
  const { missing, unreadable, dialog: Dialog } = props;
  const { off } = useSettingsShown();
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  const ids = useId();
  const problemId = `${ids}-problem`;
  const hasProblem = missing !== undefined || unreadable !== undefined;
  return (
    <>
      <button
        ref={box}
        type="button"
        className="settings-box"
        disabled={off !== undefined}
        aria-haspopup="dialog"
        aria-labelledby={`${props.nameId} ${ids}-value ${ids}-change`}
        aria-describedby={hasProblem ? problemId : undefined}
        onClick={() => setChoosing(true)}
      >
        {props.icon}
        <span id={`${ids}-value`} className="settings-box-value">
          {off === undefined ? props.value : ""}
        </span>
        <span id={`${ids}-change`} className="settings-box-action">
          {props.isSet ? "更改…" : "選擇…"}
        </span>
      </button>
      {missing !== undefined && (
        <p id={problemId} className="settings-problem">
          {missing}
        </p>
      )}
      {unreadable !== undefined && (
        <div role="alert" className="settings-problem">
          <p id={problemId}>{unreadable.reason}</p>
          {unreadable.onRetry !== undefined && (
            <button type="button" className="button" onClick={unreadable.onRetry}>
              再試一次
            </button>
          )}
        </div>
      )}
      {props.isSet && (
        <button
          type="button"
          className="settings-let-go"
          onClick={() => {
            // This button goes with what is set.
            box.current?.focus();
            props.onLetGo();
          }}
        >
          {props.letGo}
        </button>
      )}
      {choosing && <Dialog onEnd={() => setChoosing(false)} />}
    </>
  );
};
