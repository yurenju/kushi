// `node scripts/recovery/cli.ts <database> <folder> [wrangler options]`: writes a vault's
// files into a new folder, the attachments from R2 with wrangler.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { binPath, spawnPlan } from "../command.ts";
import { parseJsonc } from "../jsonc.ts";
import {
  type Attachment,
  type NotWritten,
  writeAttachment,
  writeVaultFiles,
} from "./vault-files.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));

const bucketName = (): string => {
  const config = parseJsonc(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8"));
  const buckets = isRecord(config) ? config["r2_buckets"] : undefined;
  const bucket: unknown = Array.isArray(buckets) ? buckets[0] : undefined;
  const name = isRecord(bucket) ? bucket["bucket_name"] : undefined;
  if (typeof name !== "string") throw new Error("wrangler.jsonc has no R2 bucket.");
  return name;
};

/** The errors in what wrangler said, without its notices; all of it when none is marked as one. */
const errorLines = (said: string): string => {
  const errors = stripVTControlCharacters(said)
    .split("\n")
    .filter((line) => line.includes("[ERROR]"));
  return (errors.length > 0 ? errors : [said]).join(" ").trim();
};

const [database, folder, ...options] = process.argv.slice(2);
if (database === undefined || folder === undefined) {
  process.stderr.write("node scripts/recovery/cli.ts <database.sqlite> <new folder>\n");
  process.exit(2);
}
// The repo is public: a vault in it is one `git add` away from being published.
const fromRepo = relative(root, resolve(folder));
if (!fromRepo.startsWith("..") && !isAbsolute(fromRepo)) {
  process.stderr.write("Choose a folder outside this repo, which is public.\n");
  process.exit(2);
}

const { texts, folders, attachments, notWritten } = writeVaultFiles(database, folder);
process.stdout.write(`Text files: ${texts}. Folders: ${folders}.\n`);

const bucket = bucketName();
const downloads = mkdtempSync(join(tmpdir(), "kushi-recovery-"));
/** Fetches one attachment to a name of our own, as its real one may hold what a shell acts on. */
const fetchAttachment = (attachment: Attachment): NotWritten | undefined => {
  const { hash, file } = attachment;
  if (!/^[0-9a-f]{64}$/.test(hash)) return { file, why: "The database has no hash for it." };
  const download = join(downloads, hash);
  const { command, args, shell } = spawnPlan(
    process.platform,
    binPath(process.platform, root, "wrangler"),
    [
      ...["r2", "object", "get", `${bucket}/${hash}`, "--file", download],
      ...(options.length > 0 ? options : ["--remote"]),
    ],
  );
  const got = spawnSync(command, args, {
    shell,
    encoding: "utf8",
    stdio: ["ignore", "ignore", "pipe"],
  });
  // wrangler makes the file before it knows whether it can fill it.
  if (got.status !== 0) {
    return { file, why: `wrangler: ${got.error?.message ?? errorLines(got.stderr)}` };
  }
  return writeAttachment(attachment, readFileSync(download));
};
const failed = [...notWritten];
let fetched = 0;
try {
  for (const attachment of attachments) {
    const missing = fetchAttachment(attachment);
    if (missing === undefined) fetched += 1;
    else failed.push(missing);
  }
} finally {
  rmSync(downloads, { recursive: true, force: true });
}
process.stdout.write(`Attachments: ${fetched}.\n`);
for (const { file, why } of failed) process.stdout.write(`Not written: ${file}\n    ${why}\n`);
process.exitCode = failed.length > 0 ? 1 : 0;
