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
