import { type Result, tryCatch } from "../result/index.ts";

/** The text is not JSON. */
export class NotJson {
  readonly _tag = "NotJson";
}

/** What `text`, a file's, holds as JSON. Another app may have put a BOM in front, which JSON does not take. */
export const parseJson = (text: string): Result<unknown, NotJson> =>
  tryCatch(
    (): unknown => JSON.parse(text.replace(/^\uFEFF/, "")),
    () => new NotJson(),
  );
