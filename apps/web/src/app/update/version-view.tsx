import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { useModalDialog } from "../shell/dialog.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { RunningVersion } from "./running-version.tsx";
import { commonMessages } from "../common.messages.ts";
import { versionMessages } from "./version.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * 版本, from the command palette: what the version panel
 * says, in a Dialog, or in a Bottom Sheet in the phone layout. It opens as it
 * mounts, and checks for a new version; unmount it once it closes. The focus
 * goes back to what had it before.
 */
export const VersionView = (props: { readonly onClose: () => void }) => {
  const phone = usePhoneLayout();
  // The palette it was chosen in has closed, and given the focus back.
  const [opener] = useState(() => ({
    current: document.activeElement instanceof HTMLElement ? document.activeElement : null,
  }));
  const details = <RunningVersion />;
  if (!phone) return <VersionDialog onClose={props.onClose}>{details}</VersionDialog>;
  return (
    <BottomSheet
      label={t(versionMessages.title)}
      title={t(versionMessages.title)}
      opener={opener}
      onClose={props.onClose}
    >
      {() => <div className="version-sheet">{details}</div>}
    </BottomSheet>
  );
};

const VersionDialog = (props: { readonly onClose: () => void; readonly children: ReactNode }) => {
  const { dialog } = useModalDialog();
  const title = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  // Not on 強制重設, the first button that can be pressed while it checks.
  useEffect(() => closeButton.current?.focus(), []);
  return (
    <dialog
      ref={dialog}
      className="dialog version-dialog"
      aria-labelledby={title}
      closedby="any"
      onClose={props.onClose}
    >
      <h1 id={title} className="dialog-title">
        {t(versionMessages.title)}
      </h1>
      {props.children}
      <div className="dialog-actions">
        <button
          ref={closeButton}
          type="button"
          className="button"
          onClick={() => dialog.current?.close()}
        >
          {t(commonMessages.close)}
        </button>
      </div>
    </dialog>
  );
};
