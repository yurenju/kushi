import { canOpen } from "@kushi/core/core/vault/index.ts";
import type { TrashedFile } from "@kushi/core/sync/protocol.ts";
import type { RestoreReport, TrashSession } from "@kushi/core/workflows/trash/trash-session.ts";
import { t } from "../../lib/i18n/index.ts";
import { closing, useNotices } from "../notice/notices.ts";
import { useOpening } from "../panes/panes.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { reportText } from "./trash-text.ts";
import { trashMessages } from "./trash.messages.ts";

/** One notice at a time: the last restoring is what it is about. */
const NOTICE = "trash-restored";

/** Restores files (還原), has the lists of the vault show them, and says with a notice what came of it. */
export const useRestore = (
  session: TrashSession,
): ((files: readonly TrashedFile[]) => Promise<RestoreReport>) => {
  const notices = useNotices();
  const opening = useOpening();
  const listing = useVaultListing();
  return async (files) => {
    const report = await session.restore(files);
    const { restored, left } = report;
    if (restored.length + left.length === 0) return report;
    // Waited for: 打開 is to find the file.
    if (restored.length > 0) await listing.list("own");
    const [only] = restored;
    notices.show({
      key: NOTICE,
      tone: left.length === 0 ? "info" : "warn",
      ...reportText(report),
      actions: [
        ...(only !== undefined && restored.length === 1 && left.length === 0 && canOpen(only.path)
          ? [
              {
                label: t(trashMessages.open),
                run: () => {
                  notices.dismiss(NOTICE);
                  opening.open({ kind: "file", path: only.path });
                },
              },
            ]
          : []),
        closing(notices, NOTICE),
      ],
    });
    return report;
  };
};
