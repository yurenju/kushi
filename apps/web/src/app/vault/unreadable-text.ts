import type { NotePath } from "@kushi/core/core/vault/index.ts";

/** What is wrong with a file of Kushi's own: not JSON, or not as it should be `where`. */
type Problem =
  | { readonly _tag: "NotJson" }
  | { readonly _tag: "Malformed"; readonly where: string };

/** Says that a file of Kushi's own (`name`, at `path`) cannot be read, why, and what comes of it. */
export const unreadableText = (name: string, path: NotePath, problem: Problem): string => {
  const what =
    problem._tag === "NotJson"
      ? "不是完整的 JSON"
      : `格式不對${problem.where === "" ? "" : `（${problem.where}）`}`;
  return `讀不懂${name}「${path}」：${what}。Kushi 不會改動它，修好之後再試一次。`;
};
