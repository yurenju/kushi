# 行程只從 Google 讀取，不寫進筆記庫

日、週、月顯示的**行程**（Event，見 [GLOSSARY](../../GLOSSARY.md)）正本在 Google Calendar。Kushi 伺服器保管 refresh token，app 要某幾天的行程時，由伺服器向 Google 讀，app 只在這台裝置上留著上次讀到的。每台伺服器用自己註冊的 Google OAuth client。

Kushi 的原則是檔案為主，不知道背景的人會以為行程也該是筆記庫裡的檔案。寫成檔案會有兩份正本，也會把別人的資料（邀請的內容、分享來的日曆）同步到每一份副本。

## Considered Options

- **寫成筆記庫裡的檔案**：離線和搜尋都不用另外做，但有上面說的兩個問題，而且 Google 那邊一改，每個檔案都要跟著改。
- **在瀏覽器裡直接連 Google**：不用經過伺服器，但瀏覽器拿不到長期的授權，每隔一陣子就要重新登入，CSP 也要放行 Google 的網域。
- **由官方提供共用的 client**：自架的人不用自己註冊，但 Google 要事先登記每一台伺服器的回呼網址，secret 也不能外流，還要經過 Google 審核。

## Consequences

- 本機模式沒有伺服器，所以沒有行程。
- 連結屬於伺服器上的帳號，不屬於筆記庫：同一台伺服器上的每個筆記庫都看得到同樣的行程，`ServerVault` 沒有行程的操作。
- refresh token 只在 `AccountObject` 和 Google 之間使用，不進瀏覽器、筆記庫和 log。Durable Object 自己不連 Google，由 Worker 連（`apps/server/src/google/`）。
- 只有 Kushi app 的授權能讀行程，整合金鑰和 MCP client 都不行。認的是 client ID 的路徑（`/oauth/clients/app.json`），因為部署在別處的 Kushi app 也能連到這台伺服器；別人也能在那個路徑放描述檔，所以授權頁會寫明這個 app 看得到行程。Claude 可以直接連 Google Calendar，行程又常有別人的資料。
- 權限只要讀取日曆清單和行程兩個。以後要寫回 Google 時，要另外要權限，每個人重新同意一次。
- 裝置上留著的行程在登出伺服器、中斷連結和取消勾選時清掉。
- 程式不分 client 的類型（Personal、External、Internal），差別只在 Google 那邊，見[部署文件](../deploy.md#google-calendar)。
