// What `pnpm security:check` runs: check.ts with the real network and `gh`.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import * as http from "node:http";
import { parseJsonc } from "../jsonc.ts";
import { deploymentOf, runCheck } from "./check.ts";
import type { GitHubAnswer } from "./github.ts";

const parseJson = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
};

/** `gh` prints the answer to stdout whatever its status, and fails on one that is an error. */
const gitHub = (path: string): Promise<GitHubAnswer> =>
  new Promise((resolve) => {
    execFile(
      "gh",
      ["api", "--include", "--method", "GET", path],
      { encoding: "utf8", timeout: 30_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        const [head = "", ...body] = stdout.split(/\r?\n\r?\n/);
        const status = /^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1];
        if (status !== undefined) {
          resolve({ _tag: "Answer", status: Number(status), body: parseJson(body.join("\n\n")) });
          return;
        }
        const why =
          error?.code === "ENOENT"
            ? "`gh` is not installed: https://cli.github.com"
            : "`gh` got no answer: is it signed in (`gh auth status`), and is there a network?";
        resolve({ _tag: "NoAnswer", why });
      },
    );
  });

// As in scripts/diagnostics/cli.ts: a sandbox may let requests out only through its proxy.
if ("setGlobalProxyFromEnv" in http) http.setGlobalProxyFromEnv();

process.exitCode = await runCheck({
  env: process.env,
  gitHub,
  fetch: (url, init) => fetch(url, init),
  repo: "yurenju/kushi",
  deployment: deploymentOf(
    parseJsonc(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8")),
  ),
  stdout: (text) => process.stdout.write(text),
});
