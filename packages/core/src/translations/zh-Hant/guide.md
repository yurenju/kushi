# 繁體中文的寫法

翻譯自英文原文，用台灣的用語。翻譯之前先讀這份；每句的用途看原文旁邊的 `about`。

## 譯名

詞彙照 `GLOSSARY.md`，不用它列在 _Avoid_ 的說法。常用的：

| 英文                      | 中文                         | 不用                 |
| ------------------------- | ---------------------------- | -------------------- |
| note                      | 筆記                         | 頁面、文件           |
| vault                     | 筆記庫                       | 資料庫、Workspace    |
| folder                    | 目錄                         | 資料夾、集合、分類   |
| subfolder                 | 子目錄                       |                      |
| daily note                | 每日筆記                     | 日記                 |
| task                      | 任務                         | 待辦、工作           |
| tag（任務的）             | 標籤                         | 分類、Label、Hashtag |
| week（今天的檢視）        | 一週                         | 週曆                 |
| month（今天的檢視）       | 一個月                       | 月曆                 |
| main note                 | 主筆記                       |                      |
| canvas                    | Canvas                       | 白板、畫布           |
| pane                      | 窗格，在按鈕和選單裡說「格」 | 分頁、面板           |
| template                  | 範本                         | 模板                 |
| attachment                | 附件                         |                      |
| local copy                | 本機副本                     |                      |
| conflict copy             | 衝突副本                     |                      |
| Untitled、Untitled folder | 未命名、未命名目錄           |                      |
| integration key           | 整合金鑰                     |                      |
| offline access            | 離線存取                     |                      |
| device                    | 裝置                         | 設備                 |
| table                     | 表格                         | 試算表               |
| fold、unfold              | 收合、展開                   | 折疊、摺疊           |
| repeated words            | 重複的字詞                   | 重複詞、贅字         |
| source（表格的顯示方式）  | 原始碼                       | 源碼                 |
| event                     | 行程                         | 事件、活動           |
| calendar（Google 的）     | 日曆                         | 行事曆、月曆         |
| publish                   | 發布                         | 發佈、公開、部署     |
| unpublish                 | 取消發布                     | 撤回、下架           |
| property（筆記的）        | 屬性                         | 欄位、Metadata       |
| English name（文章的）    | 英文名稱                     |                      |
| GitHub token              | GitHub 金鑰                  | 權杖、Token          |
| branch                    | 分支                         |                      |
| repo、commit              | 不翻譯                       | 儲存庫、提交         |
| connect、disconnect       | 連結、中斷連結（帳號）       |                      |
| import                    | 匯入                         | 導入                 |
| sign in、sign out         | 登入、登出                   |                      |
| rename、move、delete      | 改名、搬移、刪除             |                      |

passkey、app、Obsidian、git 這類名稱照原樣。

## 語氣

- 句子短、具體、不加人稱（不寫「您」「你」，除非不寫會看不懂）。不用驚嘆號、表情符號或「哎呀」。
- 按鈕是動詞，說會發生什麼：「開啟目錄」「刪除」「再試一次」，不用「確定」「OK」。
- 錯誤訊息說發生什麼、Kushi 做了什麼：「「2026-12-09」在別的地方被改過，已重新載入。」
- 不照英文的句型直譯，寫成中文自己的說法。

## 標點

- 全形標點，引號用「」，書名用《》，刪節號在按鈕和狀態裡用一個字元 …。
- 中英之間不加空白，顯示時會自動留空隙。例外：`Kushi` 和數字前後照現有的寫法加一個空白（「這個版本的 Kushi」「還有 {count} 個」），`Canvas` 和中文之間也加（「新增 Canvas」）；變數是文字時不加（「下載{language}」）。

## 單複數

中文只有 `other` 一種：

```json
"text": { "other": "還有 {count} 個" }
```
