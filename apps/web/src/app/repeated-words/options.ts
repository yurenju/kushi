/** Which 重複的字詞 to mark: kept on this device (localStorage), for every vault, and not synced. */
import type { RepeatedWordsOptions } from "@kushi/core/editor/core/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { readJsonSetting, writeSetting } from "../storage/local-settings.ts";

const KEY = "kushi-repeated-words";

/** What 至少幾次 can be. */
export const AT_LEAST = [2, 3, 4, 5] as const;

export const loadOptions = (): RepeatedWordsOptions => {
  const stored = readJsonSetting(KEY);
  const { within, atLeast } = isRecord(stored) ? stored : {};
  return {
    within: within === "all" ? "all" : "near",
    atLeast: AT_LEAST.find((times) => times === atLeast) ?? 2,
  };
};

export const storeOptions = (options: RepeatedWordsOptions): void =>
  writeSetting(KEY, JSON.stringify(options));
