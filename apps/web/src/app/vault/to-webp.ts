/** Converting images to WebP (轉成 WebP) as the vault's settings say, for what offers it. */
import { createContext, useContext } from "react";
import { imageMimeTypeOf } from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, panic } from "@kushi/core/lib/result/index.ts";
import type { ConvertError, Converted, WebpConverter } from "../../adapters/webp-converter.ts";
import type { VaultSettings } from "../settings/vault-settings.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";

export type ToWebp = {
  /** Whether it is offered at all: not where the browser cannot, nor in the phone layout. */
  readonly isOffered: () => boolean;
  /** `content`, that of the image called `name`, as a WebP no larger than the vault's settings have it by now. */
  readonly convert: (
    name: string,
    content: Blob,
    signal?: AbortSignal,
  ) => AsyncResult<Converted, ConvertError>;
};

export const createToWebp = (converter: WebpConverter, settings: VaultSettings): ToWebp => ({
  isOffered: () => !inPhoneLayout() && converter.isAvailable(),
  convert: async (name, content, signal) => {
    // Another device may have changed it; where that cannot be read, what was read before is gone by.
    await settings.read();
    const { maxEdge } = settings.getSnapshot();
    // Files of some kinds come from the computer without a type.
    const image = new Blob([content], { type: imageMimeTypeOf(name) ?? content.type });
    return converter.convert(image, maxEdge, signal);
  },
});

/** The vault shell provides it. */
export const ToWebpContext = createContext<ToWebp | undefined>(undefined);

export const useToWebp = (): ToWebp =>
  useContext(ToWebpContext) ?? panic("useToWebp outside an open vault");
