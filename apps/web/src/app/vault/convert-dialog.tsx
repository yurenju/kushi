import { useEffect, useId, useState } from "react";
import { MOST_WEBP_EDGE, type PixelSize } from "@kushi/core/core/images/index.ts";
import { type FileVersion, nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { namesInRow } from "../joining.ts";
import { useModalDialog } from "../shell/dialog.tsx";
import { sizeLabel } from "../size-text.ts";
import { convertingMessages } from "./converting.messages.ts";
import { type ConvertedImage, pathsTaken, useConvertImage, webpPathOf } from "./converting.ts";
import { deletingMessages } from "./deleting.messages.ts";
import { useImageStore } from "./image-store.ts";
import { type Found, useLinkCheck } from "./link-check.ts";
import { useToWebp } from "./to-webp.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** How large an image is, in pixels and in bytes. */
type Size = { readonly pixels?: PixelSize; readonly bytes: number };

/** What came of converting it, which begins as the dialog opens. */
type Conversion =
  | { readonly _tag: "Working"; readonly from?: Size }
  | {
      readonly _tag: "Converted";
      readonly from: Size;
      readonly to: Size;
      readonly webp: Blob;
      readonly version: FileVersion;
    }
  | { readonly _tag: "Useless"; readonly from: Size; readonly to: Size }
  | { readonly _tag: "Failed"; readonly from?: Size; readonly why: string };

/** Reads the image at `path` and converts it, once; unmounting gives that up. */
const useConversion = (path: NotePath): Conversion => {
  const vault = useVault();
  const toWebp = useToWebp();
  const [asked] = useState(path);
  const [conversion, setConversion] = useState<Conversion>({ _tag: "Working" });
  useEffect(() => {
    const unmounted = new AbortController();
    const { signal } = unmounted;
    const show = (now: Conversion) => {
      if (!signal.aborted) setConversion(now);
    };
    const convert = async () => {
      // Its version first: changed after that, it is not what was read, and is not converted.
      const version = await vault.readVersion(asked);
      const read = await vault.readBytes(asked);
      if (version._tag === "Err" || read._tag === "Err") {
        show({ _tag: "Failed", why: t(convertingMessages.cannotRead) });
        return;
      }
      const from = { bytes: read.value.byteLength };
      show({ _tag: "Working", from });
      const converted = await toWebp.convert(nameOf(asked), new Blob([read.value]), signal);
      match(converted, {
        Ok: ({ value }) => {
          const sizes = {
            from: { ...from, pixels: value.from },
            to: { pixels: value.to, bytes: value.webp.size },
          };
          show(
            value.webp.size < from.bytes
              ? { _tag: "Converted", ...sizes, webp: value.webp, version: version.value }
              : { _tag: "Useless", ...sizes },
          );
        },
        Err: ({ error }) =>
          show({
            _tag: "Failed",
            from,
            why: match(error, {
              ImageTooLong: () => t(convertingMessages.tooLong, { most: MOST_WEBP_EDGE }),
              NotConverted: () => t(convertingMessages.cannot),
            }),
          }),
      });
    };
    void convert();
    return () => unmounted.abort();
  }, [vault, toWebp, asked]);
  return conversion;
};

const SizeRow = (props: { readonly label: string; readonly size: Size | undefined }) => {
  const { label, size } = props;
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{size?.pixels === undefined ? "" : t(convertingMessages.pixels, size.pixels)}</td>
      <td>{size === undefined ? "" : sizeLabel(size.bytes)}</td>
    </tr>
  );
};

/** What the check found: what uses it, and what becomes of that. */
const usesText = ({ notes, canvases, tasks }: Found, file: string): string => {
  const counts = [
    [convertingMessages.notes, notes.linking.length],
    [convertingMessages.canvases, canvases.using.length],
    [convertingMessages.tasks, tasks?.length ?? 0],
  ] as const;
  const uses = counts.flatMap(([message, count]) => (count === 0 ? [] : [t(message, { count })]));
  return uses.length === 0
    ? t(convertingMessages.notUsed, { file })
    : t(convertingMessages.used, { uses: namesInRow(uses), file });
};

/** What it says under the sizes: why it cannot be done, or what will be. */
const Outcome = (props: {
  readonly conversion: Conversion;
  readonly found: Found | undefined;
  readonly file: string;
}) => {
  const { conversion, found, file } = props;
  if (conversion._tag === "Failed") return <p className="dialog-text">{conversion.why}</p>;
  if (conversion._tag === "Useless") {
    return <p className="dialog-text">{t(convertingMessages.notSmaller)}</p>;
  }
  if (found === undefined) return <p className="dialog-text">{t(deletingMessages.checking)}</p>;
  const unread = found.notes.unread + found.canvases.unread + (found.tasks === undefined ? 1 : 0);
  return (
    <>
      <p className="dialog-text">{usesText(found, file)}</p>
      {unread > 0 && (
        <p className="dialog-text">{t(convertingMessages.unread, { count: unread })}</p>
      )}
    </>
  );
};

/**
 * 把「〈檔名〉」轉成 WebP？: the confirmation (Dialog in docs/design-system.md)
 * before the image at `path` is converted. It opens as it mounts, focus on
 * 取消, converts it to tell what comes of it, and looks for what uses it;
 * 轉成 WebP waits for both. Unmount it on `onEnd`.
 */
export const ConvertDialog = (props: {
  readonly path: NotePath;
  /** The dialog closed, confirmed or not. */
  readonly onEnd: () => void;
  /** The image was replaced by the one at `to`, or that one by it again (復原), just before it goes off the lists. */
  readonly onReplaced?: (to: NotePath) => void;
  /** The note it is shown in, when asked for there: undoing in it undoes the conversion too. */
  readonly note?: NotePath | undefined;
}) => {
  const { path, onEnd, onReplaced, note } = props;
  const { dialog, end } = useModalDialog();
  const ids = useId();
  const listing = useVaultListing();
  const images = useImageStore();
  const conversion = useConversion(path);
  const check = useLinkCheck({ targets: [path], folder: undefined });
  const convertImage = useConvertImage();
  const found = check._tag === "Checked" ? check : undefined;
  const file = nameOf(webpPathOf(path, pathsTaken(listing, images)));
  const start = (image: ConvertedImage) =>
    end(() => {
      onEnd();
      void convertImage(image, { note, onReplaced });
    });
  const ready = conversion._tag === "Converted" && found !== undefined ? conversion : undefined;
  return (
    <dialog
      ref={dialog}
      className="dialog convert-dialog"
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      closedby="any"
      onClose={() => end(onEnd)}
    >
      <h1 id={`${ids}-title`} className="dialog-title">
        {t(convertingMessages.title, { name: nameOf(path) })}
      </h1>
      <div role="status" id={`${ids}-text`}>
        <table className="convert-dialog-sizes">
          <tbody>
            <SizeRow label={t(convertingMessages.now)} size={conversion.from} />
            {conversion._tag === "Working" ? (
              <tr>
                <th scope="row">{t(convertingMessages.after)}</th>
                <td colSpan={2}>{t(convertingMessages.working)}</td>
              </tr>
            ) : (
              conversion._tag !== "Failed" && (
                <SizeRow label={t(convertingMessages.after)} size={conversion.to} />
              )
            )}
          </tbody>
        </table>
        <Outcome conversion={conversion} found={found} file={file} />
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => end(onEnd)}>
          {t(commonMessages.cancel)}
        </button>
        <button
          type="button"
          className="button button-primary"
          disabled={ready === undefined}
          onClick={() => {
            if (ready !== undefined) start({ path, version: ready.version, webp: ready.webp });
          }}
        >
          {t(convertingMessages.convert)}
        </button>
      </div>
    </dialog>
  );
};
