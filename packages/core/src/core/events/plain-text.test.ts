import { expect, test } from "vitest";
import { plainText } from "./plain-text.ts";

test.each([
  ["as it was written", "第一行\n\n第二行", "第一行\n\n第二行"],
  ["Windows' lines", "one\r\ntwo", "one\ntwo"],
  ["less than", "1 < 2 and <me@example.com>", "1 < 2 and <me@example.com>"],
  [
    "addresses that begin as an element does",
    "<a.b@example.com> <s@example.com>",
    "<a.b@example.com> <s@example.com>",
  ],
  ["the same in HTML", "<b>我</b> <i@example.com>", "我 <i@example.com>"],
  [
    "a list written over lines",
    "要帶\n<ul>\n  <li>相機</li>\n  <li>書</li>\n</ul>",
    "要帶\n\n- 相機\n- 書",
  ],
  ["a title and styles", "<title>邀請</title><style>p > a {}</style>來玩", "來玩"],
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

test.each([
  ["spaces", `${" ".repeat(50_000)}甲`],
  ["spaces in HTML", `<b>甲</b>${" ".repeat(50_000)}乙`],
  ["scripts never closed", "<script>".repeat(6000)],
  ["scripts never ended", "<b>甲</b>" + "<script ".repeat(6000)],
  ["titles never closed", "<title>".repeat(6000)],
])("a description someone wrote to be slow is not: %s", (_, description) => {
  const start = Date.now();
  plainText(description);
  expect(Date.now() - start).toBeLessThan(100);
});
