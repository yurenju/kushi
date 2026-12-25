import { useUpdaterState } from "./use-updater-state.ts";
import type { Updater } from "./updater.ts";
import { versionMessages } from "./version.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * Shown when a new version was found while the app is in use. It has no
 * dismiss button: the only way out is 更新. The status region is always in the
 * page, so screen readers announce the message when it appears.
 */
export const UpdateBar = ({ updater }: { readonly updater: Updater }) => {
  const { updateReady, latest } = useUpdaterState(updater);
  return (
    <div role="status" className="update-bar">
      {updateReady && (
        <>
          <span>
            {latest._tag === "Known"
              ? t(versionMessages.newVersionNamed, { commit: latest.commit })
              : t(versionMessages.newVersion)}
          </span>
          <button type="button" className="button" onClick={updater.apply}>
            {t(versionMessages.update)}
          </button>
        </>
      )}
    </div>
  );
};
