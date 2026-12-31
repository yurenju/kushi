/**
 * Importing (匯入) into the open vault what was dropped on the sidebar:
 * read the drop, show what it would do, then copy it in, once. The plan and
 * the writing come from @kushi/core, so a Kushi server's vault can run the
 * same flow with its own writer (several files at a time, with progress).
 */
import {
  type EntryKind,
  filesToCompare,
  type ImportInput,
  type ImportOutcome,
  type ImportPlan,
  type PlannedFile,
  planImport,
  runImport,
} from "@kushi/core/core/import/index.ts";
import {
  isNote,
  nameOf,
  type NotePath,
  parseNotePath,
  type Vault,
  type VaultEntry,
} from "@kushi/core/core/vault/index.ts";
import {
  type AsyncResult,
  err,
  fromPromise,
  ok,
  panic,
  unreachable,
} from "@kushi/core/lib/result/index.ts";
import {
  DEFAULT_IGNORE_TEXT,
  type ExcludedPaths,
  IGNORE_FILE_PATH,
  parseExcludedPaths,
} from "@kushi/core/sync/excluded-paths.ts";
import {
  type Failure,
  failureOf,
  folderAt,
  noRecorder,
  type Recorder,
} from "@kushi/core/sync/diagnostics/index.ts";
import { exceededLimit, SIZE_LIMITS, type SizeLimits } from "@kushi/core/sync/index.ts";
import {
  IMPORT_FAILED_LISTED,
  type ImportFailedReason,
  type ImportFailure,
} from "@kushi/core/sync/protocol.ts";
import {
  type Dropped,
  type DroppedEntry,
  type DropReadFailed,
  readDropped,
} from "../../adapters/dropped-entries.ts";
import { vaultIn } from "@kushi/core/sync/remote-sync.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { sha256Hex } from "../../adapters/sha256.ts";
import type { Notice } from "../notice/notices.ts";
import { spacedPath } from "./spaced-path.ts";
import { sizeLabel } from "../size-text.ts";
import { sentences } from "../joining.ts";
import { commonMessages } from "../common.messages.ts";
import { importingMessages } from "./importing.messages.ts";
import { t } from "../../lib/i18n/index.ts";
import { importMark } from "./file-names.ts";
import { stampOf } from "@kushi/core/core/saving/index.ts";

/** A drop read and waiting for its confirmation. */
export type PendingImport = {
  readonly dropped: Dropped;
  readonly excluded: ExcludedPaths;
};

/** Where an entry dropped at `from` would be in the vault, inside `target`. */
const vaultPathOf = (target: NotePath | undefined, from: string): string => {
  const path = from.normalize("NFC");
  return target === undefined ? path : `${target}/${path}`;
};

/** The vault's excluded paths: its `.kushi/ignore`, or the default rules when it has none. */
export const excludedPathsOf = async (vault: Vault): Promise<ExcludedPaths> => {
  const path = parseNotePath(IGNORE_FILE_PATH);
  if (path._tag === "Err") return panic(`${IGNORE_FILE_PATH} is a vault path`);
  const read = await vault.readNote(path.value);
  // A vault whose rules cannot be read imports as a new one would.
  return parseExcludedPaths(read._tag === "Ok" ? read.value.text : DEFAULT_IGNORE_TEXT);
};

/**
 * Reads what was dropped onto `target`, leaving out what the vault's rules
 * exclude without going into an excluded folder.
 */
export const readDrop = async (
  vault: Vault,
  entries: readonly DroppedEntry[],
  target: NotePath | undefined,
): AsyncResult<PendingImport, DropReadFailed> => {
  const excluded = await excludedPathsOf(vault);
  const dropped = await readDropped(entries, (from, kind) =>
    excluded.isExcluded(vaultPathOf(target, from), kind),
  );
  return dropped._tag === "Err" ? dropped : ok({ dropped: dropped.value, excluded });
};

/** `files`, each with a name of its own, as if they were dropped. */
export const pendingFiles = async (
  vault: Vault,
  files: readonly File[],
): Promise<PendingImport> => ({
  excluded: await excludedPathsOf(vault),
  dropped: {
    source: files.map(({ name, size }) => ({ kind: "file", name, size })),
    files: new Map(files.map((file) => [file.name, file])),
  },
});

/**
 * The most `vault` takes of a file. Straight to a server, one too large is
 * held back before it is sent; synced to a folder on this computer, it goes
 * into the folder, and the sync tells it apart.
 */
export const limitsFor = (vault: Vault): { readonly limits?: SizeLimits } => {
  const remote = remoteOf(vault);
  return remote !== undefined && remote.localFolder === undefined ? { limits: SIZE_LIMITS } : {};
};

/** Every file and folder in `entries`, by path. */
export const existingIn = (entries: readonly VaultEntry[]): Map<string, EntryKind> =>
  new Map(
    entries.flatMap((entry): [string, EntryKind][] => [
      [entry.path, entry.kind],
      ...(entry.kind === "folder" ? [...existingIn(entry.children)] : []),
    ]),
  );

/** The plan as the confirmation shows it, before any content is compared. */
export const previewImport = (
  pending: PendingImport,
  target: NotePath | undefined,
  entries: readonly VaultEntry[],
  at: Date,
): ImportPlan =>
  planImport({
    source: pending.dropped.source,
    target,
    excluded: pending.excluded,
    existing: existingIn(entries),
    identical: new Set(),
    at,
    copyMark: importMark,
  });

/** What the confirmation says the drop holds. */
export type ImportSummary = {
  readonly notes: number;
  readonly others: number;
  readonly bytes: number;
  /** How many things are left out, and their names (a folder's ending in `/`), the first few. */
  readonly leftOut: number;
  readonly leftOutNames: readonly string[];
};

export const summaryOf = (plan: ImportPlan): ImportSummary => {
  const notes = plan.files.filter((file) => isNote(file.to)).length;
  const leftOut = [
    ...plan.excluded.map(({ from, kind }) =>
      kind === "folder" ? `${nameOf(from)}/` : nameOf(from),
    ),
    ...plan.unnamable.map(nameOf),
  ];
  return {
    notes,
    others: plan.files.length - notes,
    bytes: plan.files.reduce((sum, file) => sum + file.size, 0),
    leftOut: leftOut.length,
    leftOutNames: [...new Set(leftOut)].slice(0, 6),
  };
};

/** What the title and the sync status name of what was dropped: the first of it, and how many there are. */
export const sourceOf = (
  pending: PendingImport,
): { readonly name: string; readonly count: number } => ({
  name: pending.dropped.source[0]?.name ?? "",
  count: pending.dropped.source.length,
});

/**
 * Whether the dropped `file` holds the same bytes as the vault's file at
 * `path`: by the hash the vault knows for it (`known`), or else by reading it.
 */
export const sameContent = async (
  vault: Vault,
  file: File,
  path: NotePath,
  known: string | undefined,
): Promise<boolean> => {
  const [mine, theirs] = await Promise.all([
    fromPromise(
      async () => new Uint8Array(await file.arrayBuffer()),
      (cause) => cause,
    ),
    known === undefined ? vault.readBytes(path) : undefined,
  ]);
  if (mine._tag === "Err") return false;
  if (theirs === undefined) return (await sha256Hex(mine.value)) === known;
  if (theirs._tag === "Err") return false;
  const a = mine.value;
  const b = theirs.value;
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
};

/** A dropped file could not be read when it came to be written. */
class DroppedFileUnreadable {
  readonly _tag = "DroppedFileUnreadable";
  constructor(readonly cause: unknown) {}
}

/** A dropped file is over `limit`, the most the server takes, so it is not sent. */
class OverLimit {
  readonly _tag = "OverLimit";
  constructor(readonly limit: number) {}
}

/** A file not imported because it is larger than the server takes: `limit` is the most, in bytes. */
export type TooLargeFile = { readonly file: PlannedFile; readonly limit: number };

/**
 * What an import did, for its notice: the outcome's `failed` holds the
 * files too large as well, which `tooLarge` names with their limits.
 */
export type ImportDone = {
  readonly plan: ImportPlan;
  readonly outcome: ImportOutcome;
  readonly tooLarge: readonly TooLargeFile[];
};

/**
 * Copies the drop into `target`: compares the files that land on a file the
 * vault has (the same content is skipped), plans again with the vault as it
 * is now, and writes the plan into `vault`, `concurrency` files at a time,
 * calling `onProgress` once the plan is made and after each file.
 */
export const importInto = async (
  vault: Vault,
  pending: PendingImport,
  target: NotePath | undefined,
  at: Date,
  options: {
    readonly concurrency?: number;
    readonly onProgress?: (done: number, total: number) => void;
    /** The most the vault's server takes: a file over them is not sent. None for a vault on this computer. */
    readonly limits?: SizeLimits;
    /** Where the import is recorded (診斷紀錄); nowhere by default. */
    readonly recorder?: Recorder;
  } = {},
): Promise<ImportDone> => {
  const { limits, recorder = noRecorder, ...running } = options;
  const operation = recorder.start("FilesImported");
  const importing = vaultIn(vault, operation.id);
  /** Why the first file that did not come in did not. */
  let why: Failure | undefined;
  const listed = await importing.listTree();
  const base: Omit<ImportInput, "identical"> = {
    source: pending.dropped.source,
    target,
    excluded: pending.excluded,
    existing: existingIn(listed._tag === "Ok" ? listed.value : []),
    at,
    copyMark: importMark,
  };
  const hashes = remoteOf(vault)?.hashes?.();
  const identical = new Set<string>();
  for (const { from, to } of filesToCompare(base)) {
    const file = pending.dropped.files.get(from);
    if (file !== undefined && (await sameContent(importing, file, to, hashes?.get(to)))) {
      identical.add(from);
    }
  }
  const plan = planImport({ ...base, identical });
  const destinations = new Map(plan.files.map((file) => [file.from, file.to]));
  /** The limit each file too large is over, by its path in the vault. */
  const overLimit = new Map<string, number>();
  /** Why each file that did not come in did not, by its path in the vault; too large aside. */
  const whyFailed = new Map<string, Exclude<ImportFailedReason["_tag"], "TooLarge">>();
  const refuse = (to: NotePath, limit: number) => {
    const refused = new OverLimit(limit);
    overLimit.set(to, limit);
    why ??= failureOf(refused);
    return err(refused);
  };
  options.onProgress?.(0, plan.files.length);
  const outcome = await runImport(plan, {
    ...running,
    writer: {
      createFolder: (path) => importing.createFolder(path),
      createFile: async (path, bytes) => {
        const created = await importing.createFile(path, bytes);
        if (created._tag === "Ok") return created;
        why ??= failureOf(created.error);
        switch (created.error._tag) {
          // The server's word is final: it may hold a file to a smaller limit.
          case "FileTooLarge":
            overLimit.set(path, created.error.limit);
            return created;
          case "AlreadyExists":
            whyFailed.set(path, "Exists");
            return created;
          case "FileNotFound":
          case "VaultAccessFailed":
            whyFailed.set(path, "WriteFailed");
            return created;
          default:
            return unreachable(created.error);
        }
      },
    },
    read: async (from): AsyncResult<Uint8Array<ArrayBuffer>, DroppedFileUnreadable | OverLimit> => {
      const file = pending.dropped.files.get(from);
      const to = destinations.get(from);
      // The plan is made of the dropped files, each with where it goes.
      if (file === undefined || to === undefined) return panic(`${from} is not in the plan`);
      // Over the attachment's limit, it is too large whatever it holds: not read at all.
      if (limits !== undefined && file.size > limits.attachment) {
        return refuse(to, limits.attachment);
      }
      const bytes = await fromPromise(
        async () => new Uint8Array(await file.arrayBuffer()),
        (cause) => new DroppedFileUnreadable(cause),
      );
      if (bytes._tag === "Err") {
        whyFailed.set(to, "Unreadable");
        why ??= failureOf(bytes.error);
      }
      const limit =
        limits === undefined || bytes._tag === "Err"
          ? undefined
          : exceededLimit(to, bytes.value, limits);
      return limit === undefined ? bytes : refuse(to, limit);
    },
  });
  const tooLarge = outcome.failed.flatMap((file) => {
    const limit = overLimit.get(file.to);
    return limit === undefined ? [] : [{ file, limit }];
  });
  const failures = outcome.failed.map((file): ImportFailure => {
    const limit = overLimit.get(file.to);
    return {
      path: file.to,
      reason:
        limit === undefined
          ? { _tag: whyFailed.get(file.to) ?? panic(`Why ${file.to} failed is not known`) }
          : { _tag: "TooLarge", size: file.size, limit },
    };
  });
  remoteOf(vault)?.report?.({
    type: "imported",
    ...(target === undefined ? {} : { folder: target }),
    imported: outcome.written.length,
    notImported: failures.length,
    failed: failures.slice(0, IMPORT_FAILED_LISTED),
  });
  operation.end({
    outcome:
      failures.length === 0 ? "imported" : outcome.written.length === 0 ? "failed" : "partly",
    ...why,
    ...(target === undefined ? {} : { path: folderAt(target) }),
    files: outcome.written.length,
    failed: failures.length,
    skipped: plan.skipped.length,
    bytes: plan.files.reduce((sum, file) => sum + file.size, 0),
  });
  return { plan, outcome, tooLarge };
};

/** The folder as the notice names it: its path from the root, or the vault's name for the root. */
export const shownFolder = (vaultName: string, target: NotePath | undefined): string =>
  target === undefined ? vaultName : spacedPath(target);

/** What was imported into `folder`: notes, other files, or both. */
const importedText = (notes: number, others: number, folder: string): string => {
  if (others === 0) return t(importingMessages.notesDone, { count: notes, folder });
  return notes === 0
    ? t(importingMessages.othersDone, { count: others, folder })
    : t(importingMessages.bothDone, { notes, others, folder });
};

/** How many files too large the notice lists by name; the rest are counted. */
const TOO_LARGE_LISTED = 5;

/** The sentence before the files too large: the limit they are over, or each limit when they differ. */
const tooLargeText = (tooLarge: readonly TooLargeFile[]): string => {
  const count = tooLarge.length;
  const limits = [...new Set(tooLarge.map(({ limit }) => limit))].toSorted((a, b) => a - b);
  const [only] = limits;
  if (limits.length === 1 && only !== undefined) {
    return t(importingMessages.tooLarge, { count, limit: sizeLabel(only) });
  }
  const limitOf = (notes: boolean) =>
    tooLarge.find(({ file }) => isNote(file.to) === notes)?.limit ?? 0;
  return t(importingMessages.tooLargeEach, {
    count,
    notes: sizeLabel(limitOf(true)),
    others: sizeLabel(limitOf(false)),
  });
};

/** The files too large, one line each with its size, the first few; then how many more. */
const tooLargeLines = (tooLarge: readonly TooLargeFile[]): string[] => [
  ...tooLarge
    .slice(0, TOO_LARGE_LISTED)
    .map(({ file }) =>
      t(importingMessages.tooLargeFile, { name: nameOf(file.to), size: sizeLabel(file.size) }),
    ),
  ...(tooLarge.length > TOO_LARGE_LISTED
    ? [t(importingMessages.moreFiles, { count: tooLarge.length - TOO_LARGE_LISTED })]
    : []),
];

/** The notice that says how an import went (Notice in docs/design-system.md). */
export const importNotice = (
  done: ImportDone,
  folder: string,
  at: Date,
  dismiss: () => void,
): Notice => {
  const { plan, outcome, tooLarge } = done;
  const notes = outcome.written.filter((file) => isNote(file.to)).length;
  const others = outcome.written.length - notes;
  const renamed = plan.renamed.filter(({ to }) => outcome.written.some((file) => file.to === to));
  const what =
    notes + others > 0
      ? importedText(notes, others, folder)
      : plan.skipped.length > 0
        ? t(importingMessages.allThere, { folder })
        : t(importingMessages.nothing);
  const copies =
    renamed.length === 0
      ? undefined
      : t(
          renamed.every(({ to }) => isNote(to))
            ? importingMessages.noteCopies
            : importingMessages.fileCopies,
          { count: renamed.length, mark: importMark(stampOf(at)) },
        );
  const otherFailures = outcome.failed.length - tooLarge.length;
  const failed =
    otherFailures === 0 ? undefined : t(importingMessages.failed, { count: otherFailures });
  if (outcome.failed.length === 0) {
    return { key: "import-done", tone: "info", text: sentences(what, copies) };
  }
  return {
    key: "import-done",
    tone: "warn",
    text: sentences(
      what,
      copies,
      failed,
      tooLarge.length === 0 ? undefined : tooLargeText(tooLarge),
    ),
    ...(tooLarge.length === 0 ? {} : { lines: tooLargeLines(tooLarge) }),
    actions: [{ label: t(commonMessages.close), run: dismiss }],
  };
};
