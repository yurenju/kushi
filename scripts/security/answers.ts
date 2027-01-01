// Reading the JSON the services answer with.
import { isRecord } from "../../packages/core/src/lib/record/index.ts";

export type Get = (url: string, init?: RequestInit) => Promise<Response>;

/** The records of a list; none when it is no list. */
export const records = (value: unknown): readonly Readonly<Record<string, unknown>>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];
