import { expect, test } from "vitest";
import { fromTemplate } from "./template.ts";

test.each([
  [
    "the day, wherever it is asked for",
    "# {{date}}\n- [ ] {{date}} 記帳\n",
    "# 2026-12-23\n- [ ] 2026-12-23 記帳\n",
  ],
  ["nothing asked for", "## 筆記\r\n\r\n$& $1\n", "## 筆記\r\n\r\n$& $1\n"],
  [
    "what looks like it but is not",
    "{{ date }} {{Date}} {{time}} {date}",
    "{{ date }} {{Date}} {{time}} {date}",
  ],
  ["one inside braces", "{{{date}}}", "{2026-12-23}"],
  ["nothing at all", "", ""],
])("%s", (_, template, text) => {
  expect(fromTemplate(template, "2026-12-23")).toBe(text);
});

test("a task line of the template is a checkbox of the day's own", () => {
  const template = "- [ ] 伸展 ^t-a1\r\n> 1. [x] 看信 ^t-b2 \n段落 ^t-c3";
  expect(fromTemplate(template, "2026-12-23")).toBe("- [ ] 伸展\r\n> 1. [x] 看信\n段落 ^t-c3");
});
