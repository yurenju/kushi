import { err, fromPromise, ok, type AsyncResult } from "../../lib/result/index.ts";
import { LatestVersionUnreachable } from "./updater.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * Short hash of the deployed build, from the version.json that vite.config.ts
 * writes. Bypasses every cache, so it tells the truth even when the service
 * worker is stuck on an old version.
 */
export const fetchDeployedCommit = async (): AsyncResult<string, LatestVersionUnreachable> => {
  const response = await fromPromise(
    () => fetch("/version.json", { cache: "no-store" }),
    (cause) => new LatestVersionUnreachable(cause),
  );
  if (response._tag === "Err") return response;
  if (!response.value.ok) return err(new LatestVersionUnreachable(response.value.status));
  const body = await fromPromise(
    () => response.value.json(),
    (cause) => new LatestVersionUnreachable(cause),
  );
  if (body._tag === "Err") return body;
  const commit: unknown = isRecord(body.value) ? body.value["commit"] : undefined;
  if (typeof commit !== "string" || commit === "") {
    return err(new LatestVersionUnreachable(body.value));
  }
  return ok(commit.slice(0, 7));
};
