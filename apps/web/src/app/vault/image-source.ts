/** Reading the images a note embeds, for the editor and the cards (卡片) of a canvas. */
import type { ReadBytesError, Vault } from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, mapError } from "@kushi/core/lib/result/index.ts";
import { isOffline } from "../../adapters/remote-vault.ts";
import { ImageOffline, type ReadImageError } from "../../editor/view/index.ts";

/** `read`, bytes of an image of `vault`, telling one that only waits for the server from one that failed. */
export const asImageRead = async (
  vault: Vault,
  read: AsyncResult<Uint8Array<ArrayBuffer>, ReadBytesError>,
): AsyncResult<Uint8Array<ArrayBuffer>, ReadImageError> =>
  mapError(await read, (error) =>
    error._tag === "VaultAccessFailed" && isOffline(vault) ? new ImageOffline() : error,
  );
