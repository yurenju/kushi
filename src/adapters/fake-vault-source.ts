import { ok } from "../lib/result/index.ts";
import type { OpenOutcome, VaultSource, VaultStart } from "./vault-source.ts";

/**
 * A vault source that answers as told, for app tests and for `pnpm dev`
 * with `?fake-vault=` (see docs/agents/testing.md): it starts in `start`,
 * and the folder picker gives `pick()`, cancelled when there is none.
 */
export const fakeVaultSource = (options: {
  readonly start: VaultStart;
  readonly pick?: () => OpenOutcome;
}): VaultSource => ({
  start: async () => options.start,
  open: async () => ok(options.pick?.() ?? { _tag: "Cancelled" }),
});
