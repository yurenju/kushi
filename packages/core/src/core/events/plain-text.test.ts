import { expect, test } from "vitest";
import { plainText } from "./plain-text.ts";

test.each([
  ["as it was written", "第一行\n\n第二行", "第一行\n\n第二行"],
  ["Windows' lines", "one\r\ntwo", "one\ntwo"],
  ["less than", "1 < 2 and <me@example.com>", "1 < 2 and <me@example.com>"],
  ["escaped", "Q&amp;A", "Q&A"],
  ["lines of HTML", "一<br>二<br/>三<p>四</p><p>五</p>", "一\n二\n三\n四\n五"],
  ["a list", "<ul><li>帶相機</li><li><b>帶書</b></li></ul>", "- 帶相機\n- 帶書"],
  ["a link", '<a href="https://example.com/a?b=1&amp;c=2">地圖</a>&nbsp;在這裡', "地圖 在這裡"],
  ["a script", "前<script>alert(1)</script>後", "前後"],
  [
    "escaped HTML stays text",
    "<b>打</b> &lt;img src=x onerror=alert(1)&gt;",
    "打 <img src=x onerror=alert(1)>",
  ],
  ["characters by number", "&#39;&#x4e2d;&#0;&#xd800;", "'中&#0;&#xd800;"],
  ["nothing", "<p>  </p><br>", ""],
])("a description: %s", (_, description, text) => {
  expect(plainText(description)).toBe(text);
});
