import { err, ok, panic, type Result } from "../../lib/result/index.ts";

declare const notePathBrand: unique symbol;

/**
 * Where an entry sits in the vault: relative to its root, `/`-separated,
 * extension included, for example `日記/2026-12-10.md` (GLOSSARY: 筆記路徑).
 * Folders have one too. Only `parseNotePath` and adapters listing a real
 * vault make them.
 */
export type NotePath = string & { readonly [notePathBrand]: true };

/** A string that cannot name anything inside a vault. */
export class InvalidNotePath {
  readonly _tag = "InvalidNotePath";
  constructor(readonly raw: string) {}
}

/**
 * Parses a path from outside (the address bar, a link) into a `NotePath`:
 * non-empty segments, no leading or trailing `/`, no `.` or `..`, no `\`.
 */
export const parseNotePath = (raw: string): Result<NotePath, InvalidNotePath> =>
  isNotePath(raw) ? ok(raw) : err(new InvalidNotePath(raw));

const isNotePath = (raw: string): raw is NotePath =>
  raw !== "" &&
  !raw.includes("\\") &&
  raw.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");

/** The last segment of a path: the file or folder name. */
export const nameOf = (path: NotePath): string => path.slice(path.lastIndexOf("/") + 1);

/** The path of `name` inside the folder at `parent` (the root when undefined). */
export const childPath = (parent: NotePath | undefined, name: string): NotePath => {
  const path = parent === undefined ? name : `${parent}/${name}`;
  return isNotePath(path) ? path : panic(`"${name}" is not a file or folder name`);
};

/** Whether the file at `path` is a note, which Kushi can open: a Markdown file. */
export const isNote = (path: string): boolean => path.endsWith(".md");
