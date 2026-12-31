// `node scripts/recovery/cli.ts <database> <folder> [wrangler options]`: writes a vault's
// files into a new folder, the attachments from R2 with wrangler.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isRecord } from "../../packages/core/src/lib/record/index.ts";
import { binPath, spawnPlan } from "../command.ts";
import { parseJsonc } from "../jsonc.ts";
import { writeVaultFiles } from "./vault-files.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));

const bucketName = (): string => {
  const config = parseJsonc(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8"));
  const buckets = isRecord(config) ? config["r2_buckets"] : undefined;
  const bucket: unknown = Array.isArray(buckets) ? buckets[0] : undefined;
  const name = isRecord(bucket) ? bucket["bucket_name"] : undefined;
  if (typeof name !== "string") throw new Error("wrangler.jsonc has no R2 bucket.");
  return name;
};

const [database, folder, ...options] = process.argv.slice(2);
if (database === undefined || folder === undefined) {
  process.stderr.write("node scripts/recovery/cli.ts <database.sqlite> <new folder>\n");
  process.exit(2);
}

const { texts, folders, attachments } = writeVaultFiles(database, folder);
process.stdout.write(`Text files: ${texts}. Folders: ${folders}.\n`);

const bucket = bucketName();
const missing = attachments.filter(({ hash, file }) => {
  mkdirSync(dirname(file), { recursive: true });
  const { command, args, shell } = spawnPlan(
    process.platform,
    binPath(process.platform, root, "wrangler"),
    [
      ...["r2", "object", "get", `${bucket}/${hash}`, "--file", file],
      ...(options.length > 0 ? options : ["--remote"]),
    ],
  );
  return spawnSync(command, args, { shell, stdio: "ignore" }).status !== 0;
});
process.stdout.write(`Attachments: ${attachments.length - missing.length}.\n`);
for (const { hash, file } of missing) process.stdout.write(`Not fetched: ${file} (${hash})\n`);
process.exitCode = missing.length > 0 ? 1 : 0;
