# 英文的寫法

英文是原文，寫在程式碼的 `<area>.messages.ts`，其他語言都從它翻譯。寫之前先讀這份。

## 譯名

名稱照 `GLOSSARY.md` 每個詞條的英文，句子裡用小寫。常用的：

| 中文                   | 英文                      |
| ---------------------- | ------------------------- |
| 筆記                   | note                      |
| 筆記庫                 | vault                     |
| 目錄                   | folder                    |
| 子目錄                 | subfolder                 |
| 每日筆記               | daily note                |
| 任務                   | task                      |
| 標籤                   | tag                       |
| 一週                   | week                      |
| 一個月                 | month                     |
| 主筆記                 | main note                 |
| Canvas                 | canvas                    |
| 連線                   | connection                |
| 子任務                 | subtask                   |
| 任務過期               | overdue                   |
| 任務已取消             | Cancelled                 |
| 活動紀錄               | activity log              |
| 範本                   | template                  |
| 附件                   | attachment                |
| 本機副本               | local copy                |
| 衝突副本               | conflict copy             |
| 還沒取名的檔案、目錄   | Untitled、Untitled folder |
| 整合金鑰               | integration key           |
| 離線存取               | offline access            |
| 裝置                   | device                    |
| 行程                   | event                     |
| 日曆（Google 的）      | calendar                  |
| 連結、中斷連結（帳號） | connect、disconnect       |
| 發布                   | publish                   |
| 取消發布               | unpublish                 |
| 屬性（筆記的）         | property                  |
| GitHub 金鑰            | GitHub token              |
| 英文名稱（文章的）     | English name              |
| 匯入                   | import                    |
| 登入、登出             | sign in、sign out         |
| 改名、搬移、刪除       | rename、move、delete      |

## 語氣

- 短、具體，說發生什麼、Kushi 做了什麼。不用驚嘆號、表情符號、`please`、`sorry`、`oops`。
- 只有第一個字和專有名詞大寫（sentence case）：Daily notes、Sign out，不寫 Daily Notes。
- 按鈕用動詞，說會發生什麼：Delete、Open the account page、Try again。不用 OK、Yes、Submit。會再打開對話框的，後面加 …。
- 標題、按鈕、選項、欄位名稱不加句號；完整的句子加。
- 可以用縮寫（can’t、isn’t、won’t）。需要稱呼使用者時用 you、your；不用 we 稱呼 Kushi。
- 「離線時」「連上之後」這類條件放在句子前面或後面都可以，但先說結果通常比較清楚。

## 標點

- 用彎的引號 “ ”、撇號 ’，刪節號用一個字元 …。
- 筆記、目錄、筆記庫的名稱放在 “ ” 裡：Can’t find “{folder}”.
- 完整的句子之間空一格。

## 單複數

有數量的句子寫 `one` 和 `other` 兩種，兩種都寫成完整的句子，不要寫 `change(s)`：

```ts
en: { one: "{count} change", other: "{count} changes" }
```
