# 發布由 Kushi 伺服器寫進 GitHub repo

**發布**（Publish，見 [GLOSSARY](../../GLOSSARY.md)）把一篇筆記和它用到的圖片寫進使用者設定的 GitHub repo，成為一個 commit，之後由網站自己的流程更新。commit 由 Kushi 伺服器做：發布要用 GitHub 金鑰，也要用附件的內容，兩樣都在伺服器上，瀏覽器不必留著金鑰。

## Considered Options

- **Kushi 自己當 blog**：不用 GitHub，但已經有 blog 的人得搬家，樣式、RSS、留言也都要從頭做。之後可以為還沒有 blog 的人做，和這裡不衝突。
- **用 GitHub App 取得權限**：權限可以自動更新，但每個自架的人都要先註冊一個 GitHub App。fine-grained token 只要在 GitHub 按幾下，一樣能限定在一個 repo。
- **在瀏覽器裡直接呼叫 GitHub**：金鑰要存在每台裝置上，附件也要先下載下來再送出去。

## Consequences

- 本機模式沒有伺服器，不能發布。同步到電腦上的目錄的筆記庫在伺服器上，可以。
- 金鑰存在那個筆記庫的 Durable Object，和驗證過的 repo 綁在一起，只送給 GitHub 的 API，不會再送回 app，也不進 log。app 只知道有沒有金鑰、是哪個 repo 的、什麼時候到期。過期了要使用者自己換。
- 其他發布的設定跟著筆記庫，存在 `.kushi/settings.json`。能寫筆記庫的裝置和 agent 都改得了它，所以伺服器照不可信的輸入處理，repo 換了就不用原本的金鑰。
- 只有 Kushi app 的授權能發布，整合金鑰和 MCP client 都不行，判斷的方式同行程（[ADR 0026](0026-events-are-read-from-google-and-not-written-into-the-vault.md)）。
- 要送什麼由伺服器從存著的筆記自己算，和預覽用同一份程式（`packages/core/src/editor/core/publication.ts`）。圖片也算在裡面，比的是內容的 hash。結果和使用者看過的不同就不送，請他再看一次。
- 圖片放在文章旁邊的 `assets/`，文章裡一律寫成 `![替代文字](./assets/檔名)`。檔名照筆記庫裡的，只換掉網址和檔案系統不能用的字元；不同的圖片同名時，後面的加編號，不分大小寫，因為有的電腦分不出 `A.png` 和 `a.png`。Kushi 不編造替代文字：筆記沒寫就留空。
- 圖片從 R2 一次一張、邊讀邊轉成 base64 送給 GitHub，不整張放進 Worker 的記憶體（128 MB）。一張最多 20 MB、一篇最多 50 張、共 100 MB（`packages/core/src/core/publishing/assets.ts`）：GitHub 沒有寫建立 blob 的大小上限，但每分鐘只接受 80 個寫入的請求。分支被別人移動而重做時，用已經送過的圖片，不再上傳。
- 圖片多的時候要送一陣子，中途要開著 Kushi：連線斷掉之後（關掉分頁、手機休眠），Worker 的 `waitUntil` 最多只再跑 30 秒。斷在送圖片時不會留下什麼，分支還沒動，筆記也沒變，再發布一次就好。所以有圖片時，發布中的通知會請使用者先不要關掉 Kushi，不另外做背景佇列。
- 裝置有、伺服器沒有的圖片（還沒同步，或被忽略規則擋住）不能發布。app 先等這篇筆記和它的圖片同步完，不等其他檔案。
- 筆記有沒有發布，看它自己的屬性 `published`（網址）和 `published_to`（在 repo 的位置），所以改名、搬移之後還是同一篇文章，刪掉這兩個屬性就當作沒發布過。
- commit 成功和寫回筆記是兩件事，中間可能斷掉。伺服器在移動分支之前先記下那個 commit，下一次先查它有沒有進去，有就只補寫屬性，不會發布兩次。同一篇筆記一次只有一個發布，由 Durable Object 登記，每送完一張圖片、每次移動分支前更新，一分鐘後失效，Worker 中斷也不會一直鎖著；還可能成功的嘗試（一分鐘內）不會忘掉。筆記進了垃圾桶，記錄跟著它，還原後認得出來。它同時記下送出去的每個檔案的 git blob hash。
- 不用 force push。別人剛好也推了 commit 時，在新的 commit 上重做，最多幾次。
