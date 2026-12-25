// The names Kushi gives files (apps/web/src/app/vault/file-names.messages.ts),
// from the translations as they are, in every language there is.
import { expect, test } from "vitest";
import { fileNameMessages } from "../../apps/web/src/app/vault/file-names.messages.ts";
import {
  conflictCopyName,
  isConflictCopyName,
} from "../../packages/core/src/core/saving/conflict-copy.ts";
import {
  createTranslator,
  isTranslated,
  type Language,
  languages,
} from "../../packages/core/src/lib/i18n/index.ts";
import { textsOf } from "./files.ts";

const AT = new Date(2026, 11, 25, 10, 30);

const translatorOf = (language: Language) => {
  const texts = isTranslated(language) ? textsOf(language, "web") : {};
  return createTranslator(() => ({ language, texts }));
};

test.each(languages)("a conflict copy named in %s is known for one, the next too", (language) => {
  const t = translatorOf(language);
  const naming = {
    at: AT,
    copyMark: (when: string) => t(fileNameMessages.conflictMark, { when }),
  };
  for (const note of ["散步.md", "Walk.md", "點子.canvas"]) {
    const first = conflictCopyName(note, naming, new Set());
    const second = conflictCopyName(note, naming, new Set([first]));
    expect([first, second].map((copy) => isConflictCopyName(copy, note))).toEqual([true, true]);
    expect(second).not.toBe(first);
  }
});

test("each language has its own names", () => {
  const namesIn = (language: Language) => {
    const t = translatorOf(language);
    const when = "12-25 10.30";
    return [
      t(fileNameMessages.untitled),
      t(fileNameMessages.folder),
      `散步${t(fileNameMessages.conflictMark, { when })}.md`,
      `散步${t(fileNameMessages.importMark, { when })}.md`,
    ];
  };
  expect(namesIn("en")).toEqual([
    "Untitled",
    "Untitled folder",
    "散步 (Kushi conflict 12-25 10.30).md",
    "散步 (imported 12-25 10.30).md",
  ]);
  expect(namesIn("zh-Hant")).toEqual([
    "未命名",
    "未命名目錄",
    "散步（Kushi 衝突 12-25 10.30）.md",
    "散步（匯入 12-25 10.30）.md",
  ]);
  expect(namesIn("ja")).toEqual([
    "無題",
    "無題のフォルダ",
    "散步（Kushi 競合 12-25 10.30）.md",
    "散步（インポート 12-25 10.30）.md",
  ]);
});
