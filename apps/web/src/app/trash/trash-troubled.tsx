import { useState } from "react";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";

/** In place of what could not be read from the server: why, and 再試一次. */
export const TrashTroubled = (props: {
  readonly text: string;
  /** Resolves, where it can, once it is known whether it was read. */
  readonly onRetry: () => void | Promise<void>;
}) => {
  const [trying, setTrying] = useState(false);
  const retry = async () => {
    if (trying) return;
    setTrying(true);
    await props.onRetry();
    setTrying(false);
  };
  return (
    <div className="trash-troubled">
      <p className="trash-note" role="alert">
        {props.text}
      </p>
      <button type="button" className="button" aria-disabled={trying} onClick={() => void retry()}>
        {t(commonMessages.tryAgain)}
      </button>
    </div>
  );
};
