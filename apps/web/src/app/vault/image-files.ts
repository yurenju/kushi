/** Which of the files pasted or dropped are images Kushi shows, and what they are called. */
import { imageMimeTypeOf, isImagePath, pastedImageName } from "@kushi/core/core/vault/index.ts";

/** What an image is called that came with no name for its kind. */
const EXTENSIONS: ReadonlyMap<string, string> = new Map(
  ["png", "jpg", "gif", "webp", "svg", "avif", "bmp"].map((extension) => [
    imageMimeTypeOf(`x.${extension}`) ?? "",
    extension,
  ]),
);

/** What browsers call an image that is no file, as a screenshot is. */
const NO_NAME = /^(?:image(?:\.\w+)?)?$/i;

const extensionOf = (file: File): string | undefined =>
  isImagePath(file.name) ? /[^.]+$/.exec(file.name)?.[0] : EXTENSIONS.get(file.type);

/**
 * The images among `files`, each under a name that says what kind it is; one
 * that was `pastedAt` a time and has no name of its own is called by that.
 * `others` is how many are none.
 */
export const imagesAmong = (
  files: readonly File[],
  pastedAt?: Date,
): { readonly images: readonly File[]; readonly others: number } => {
  const images = files.flatMap((file) => {
    const extension = extensionOf(file);
    if (extension === undefined) return [];
    const name =
      pastedAt !== undefined && NO_NAME.test(file.name)
        ? pastedImageName(pastedAt, extension.toLowerCase())
        : isImagePath(file.name)
          ? file.name
          : `${file.name}.${extension}`;
    return [name === file.name ? file : new File([file], name, { type: file.type })];
  });
  return { images, others: files.length - images.length };
};
