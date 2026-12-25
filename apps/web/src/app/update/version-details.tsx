import { useState } from "react";
import { match, unreachable, type AsyncResult } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import type { ResetFailed } from "./reset.ts";
import { useUpdaterState } from "./use-updater-state.ts";
import type { Updater, UpdaterState } from "./updater.ts";
import { versionMessages } from "./version.messages.ts";

export type VersionProps = {
  /** Short hash of the running build. */
  readonly commit: string;
  /** Undefined without a service worker, as under `pnpm dev`. */
  readonly updater: Updater | undefined;
  readonly reset: () => AsyncResult<void, ResetFailed>;
};

const latestLine = (commit: string, { latest, updateReady }: UpdaterState): string => {
  switch (latest._tag) {
    case "NotChecked":
    case "Checking":
      return t(versionMessages.checking);
    case "Unreachable":
      return t(versionMessages.unreachable);
    case "Known":
      if (latest.commit === commit) return t(versionMessages.upToDate);
      return t(updateReady ? versionMessages.downloaded : versionMessages.downloading, {
        commit: latest.commit,
      });
    default:
      return unreachable(latest);
  }
};

/**
 * Which version runs and whether there is a newer one, with 檢查更新 and,
 * for an app stuck on an old one, 強制重設. What it is in checks as it opens.
 */
export const VersionDetails = ({ commit, updater, reset }: VersionProps) => {
  const state = useUpdaterState(updater);
  const [step, setStep] = useState<"idle" | "confirming" | "failed">("idle");
  const unavailable = updater === undefined;

  const runReset = async (): Promise<void> => {
    const result = await reset();
    match(result, { Ok: () => {}, Err: () => setStep("failed") });
  };

  return (
    <>
      <p>{t(versionMessages.running, { commit })}</p>
      <p>{unavailable ? t(versionMessages.noServiceWorker) : latestLine(commit, state)}</p>
      {step === "idle" && (
        <div className="version-panel-actions">
          <button
            type="button"
            className="button"
            disabled={unavailable || state.latest._tag === "Checking"}
            onClick={() => void updater?.check()}
          >
            {t(versionMessages.check)}
          </button>
          <button
            type="button"
            className="button"
            disabled={unavailable}
            onClick={() => setStep("confirming")}
          >
            {t(versionMessages.reset)}
          </button>
        </div>
      )}
      {step === "confirming" && (
        <>
          <p>{t(versionMessages.resetAbout)}</p>
          <div className="version-panel-actions">
            <button type="button" className="button" onClick={() => setStep("idle")}>
              {t(commonMessages.cancel)}
            </button>
            <button type="button" className="button" onClick={() => void runReset()}>
              {t(versionMessages.resetConfirm)}
            </button>
          </div>
        </>
      )}
      {step === "failed" && <p>{t(versionMessages.resetFailed)}</p>}
    </>
  );
};
