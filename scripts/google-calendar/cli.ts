// `node scripts/google-calendar/cli.ts <command> ...`: how
// scripts/google-calendar.sh asks google-calendar.ts. Problems go to stderr
// with exit code 1. The secret only ever comes through stdin: arguments show
// in the list of processes.
import { readFileSync } from "node:fs";
import {
  callbackUrl,
  type Read,
  readClientId,
  readSecret,
  secretsJson,
} from "./google-calendar.ts";

const fail: (problem: string) => never = (problem) => {
  process.stderr.write(`  ${problem}\n`);
  process.exit(1);
};
const print = (line: string): void => {
  process.stdout.write(`${line}\n`);
};
const valueOf = (read: Read): string => (read.ok ? read.value : fail(read.problem));

const commands: Record<string, (args: readonly string[]) => void> = {
  /** arg: the server's origin → the callback URL to register. */
  "callback-url": ([origin = ""]) =>
    print(callbackUrl(origin) ?? fail("不知道伺服器的網址，先部署一次。")),

  /** arg: what was pasted → the client ID. */
  "client-id": ([input = ""]) => print(valueOf(readClientId(input))),

  /** arg: the client ID; stdin: the pasted secret → what `wrangler secret bulk` reads. */
  secrets: ([id = ""]) =>
    print(secretsJson(valueOf(readClientId(id)), valueOf(readSecret(readFileSync(0, "utf8"))))),
};

const [name = "", ...args] = process.argv.slice(2);
const command = commands[name] ?? fail(`unknown command: ${name}`);
command(args);
