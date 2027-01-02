# 改同步協定：加一個 `ServerVault` 操作要改哪些地方

同步協定（Sync Protocol）是 Kushi app 和 Kushi 伺服器（Kushi Server）之間的約定，介面是 `packages/core/src/sync/protocol.ts` 的 `ServerVault`。它有兩個實作：記憶體版伺服器（給 app、同步核心的測試用）和真的 Worker（client 透過 HTTP 跟它講話）。兩者由同一份合約測試（contract test）`describeProtocolContract` 約束。

加一個操作，或在變更事件（change event）裡加欄位，要改的檔案分散在 `packages/core`、`apps/server`、`apps/web` 三個套件。下面照 PR #240 加 `activity`（讀活動紀錄，Activity Log）和 `report`（送回報，Report）時的順序列出來。設計上的理由見這幾份 ADR，這裡不重複：

- [ADR 0016](../adr/0016-the-activity-log-reads-the-change-log.md)：活動紀錄從變更紀錄（change log）讀出來。
- [ADR 0011](../adr/0011-self-hosted-kushi-server-caches-on-demand-and-does-whole-vault-work.md)：遠端模式（Remote Mode）怎麼用 Kushi 伺服器。
- [ADR 0013](../adr/0013-local-copy-runs-the-sync-engine-in-the-browser.md)：本機副本（Local Copy）在瀏覽器裡跑同步引擎。
- [ADR 0014](../adr/0014-integration-keys-for-services-that-cannot-sign-in.md)：整合金鑰（Integration Key）。

## 相容規則：先想好舊 client 和舊伺服器

伺服器和 client 不會同時更新：使用者的瀏覽器分頁可能比伺服器舊，也可能比伺服器新。`API_VERSION` 只在真的不相容時才加一（client 接受目前和前一個版本，見 `checkApiVersion`），所以平常的擴充都要讓兩邊互相容忍：

- **新欄位一律選填，舊 client 要能忽略它。** client 的 parser 只取它認得的欄位，多出來的欄位不會出錯，例如 `create` 事件的 `conflictOf`。檔案的修改時間（modification time，`modifiedAt`）也是這樣加的：舊伺服器的清單和升級前記下的變更事件沒有它，client 要當成「不知道」，不能假設一定有；`applyChange` 遇到沒有它的 `write` 會留著上次知道的時間。
- **筆記標題（`title`）也是選填**，在檔案清單、`write` 和 `create` 事件、寫入的回應裡，是筆記的 `title` 屬性（`noteTitleOf`）。有三種情況：文字是標題，`null` 是這篇筆記確定沒有，不帶這個欄位是不知道（不是筆記、舊伺服器、升級前記下的事件、伺服器沒有當文字存的檔案）。和修改時間不同，`applyChange` 遇到不帶 `title` 的 `write` 要丟掉上次知道的，因為內容已經換了。不知道時，client 用這台裝置讀過的，再沒有就用檔名。
- 瀏覽器快取裡從前留下的清單沒有 `title` 時，每次載入頁面最多多列一次來補（`fillIn`）；本機副本記在同步狀態的 `titles`，沒有這一欄的舊狀態等下一次完整同步補上。
- **`move` 的 `notRewritten` 也是選填**：伺服器說哪些 Canvas 可能還寫著舊路徑，沒有時不帶這個欄位。舊伺服器不改寫 Canvas，也不會說；舊 client 忽略它，收到 Canvas 的 `renameLinks` 寫入就照一般的變更下載。
- **`move` 的 `descriptions` 也是選填**：伺服器改了幾個任務的說明裡的連結（`rewritten`），還有沒有改不了的（`left`，任務檔案讀不懂、版本較新，或改了會超過上限）。沒有要改的就不帶。舊伺服器不改說明，也不會說；新的 client 不補改，說明的連結就留著舊名稱。
- **`move` 帶 `links: "rewrite"` 時，任務檔案和設定檔也在同一步跟著改**，搬單一檔案時也會改到任務（說明裡的連結）（`sync/server-move.ts` 的 `filesFollowing`），記成 `reason: "edit"` 的 `write`，放在所有 `renameLinks` 的寫入之後：`createRelinkLog` 把搬移後面連續的 `renameLinks` 當成能重做的改寫，標錯的話 client 會用自己的版本蓋掉它。它們不列在 `rewritten`。伺服器沒有回報自己會不會做：新的 client 不改任務檔案，所以連到舊伺服器時搬了目錄，任務的連結會斷，要重新選；設定檔則由 client 重讀之後補上。
- **不要在 `ChangeEvent` 加新的 `type`。** `parseChanges` 只要有一個事件不認得，整批變更就當成「不是協定」丟掉，舊 client 會一直接不下去。活動紀錄（`parseActivityPage`）不一樣，它會略過不認得的那一筆，所以新種類的活動或回報可以加。
- **伺服器不認得的東西要略過，不是拒絕。** 新 client 送給舊伺服器的回報，如果種類不認得就略過（`report` 的說明寫了這條，`protocol.test.ts` 也有測）；舊伺服器回傳時沒有新欄位，client 要給預設值（例如 `ActivityPage.problems` 沒有時當 0）。
- **舊伺服器沒有新的操作時，它回 404 `no_such_route`。** client 要決定這代表什麼：縮圖（Thumbnail，`thumbnail`）當成 `NoThumbnail`，而且不帶 `hash`，client 才不會把「伺服器太舊」記成「這個內容沒有縮圖」。沒有特別處理的操作會得到 `ServerUnreachable`。
- **刪除的筆記庫回 403 `forbidden`，多帶一個 `deleted`**（什麼時候、在哪個裝置刪除的），只給 Kushi app，整合金鑰和 MCP client 看到的和從來沒有這個筆記庫一樣。client 讀成 `Forbidden.deleted`，停止同步、留著沒送出的修改；舊 client 忽略它，照「目前的登入不能打開」處理。沒有 `deleted` 的 403 不能當成刪除。`GET /api/vaults` 也多了 `deleted`（還能還原的）和 `purged`（已經永久刪除的 ID，裝置才能清掉快取），都是選填：舊伺服器沒有 `deleted`，client 就不提供刪除。整個筆記庫的操作（刪除、還原、數量）不在 `ServerVault` 裡，在 `packages/core/src/sync/server-vaults.ts` 和 `apps/server/src/api/vaults.ts`，理由見 [ADR 0030](../adr/0030-a-deleted-vault-waits-30-days-on-the-server.md)。
- **垃圾桶頁要的東西一起加，用一個旗標說伺服器有沒有**：`trash` 帶 `openings=1` 時每一筆的 `opening`（筆記開頭的文字；要讀每篇的內容，所以只有垃圾桶頁會要，空白是 `""`，不是筆記或沒有文字可寫時不帶）、`keptUntil`（筆記庫刪除過又還原，留得比 30 天久時才帶）、`readTrashed`（`GET /trashed?id=`，讀刪除的檔案）、`restoreTrashed` 的 `rename`（`&rename=1`，名稱被用掉時在同一個交易裡加數字）。`opening` 和 `readTrashed` 只給 Kushi app，整合金鑰拿不到。舊伺服器會忽略 `rename` 而回 `AlreadyExists`，所以 `GET /api/vaults` 多帶 `trashPage: true`，client 看到它才放入口。MCP 的 `restore_from_trash` 和刪除後的「復原」不帶 `rename`，名稱被用掉時照舊拒絕。
- **修改紀錄要的東西也一樣一起加**：`history` 每一版的 `actor`（誰改的：種類、顯示的名稱，和活動紀錄同一套規則）和 `actor.id`，活動紀錄每一筆的 `actor.id` 也是同一個。`id` 只用來判斷「是不是同一個」，因為兩台裝置的名稱可能相同；內容沒有意義，不要拆開來讀。都只給 Kushi app：名稱和 ID 由路由補上（`apps/server/src/api/activity.ts`），MCP 的 `note_history` 不變，整合金鑰照舊不能讀歷史版本。不知道是誰改的版本不帶 `actor`。舊伺服器沒有這些，所以 `GET /api/vaults` 多帶 `changeHistory: true`，client 看到它才放入口。
- **伺服器的規則寫進合約測試**（見第 8 步），不要只寫在其中一邊的測試。

## 要改的地方，依序

### 1. 介面與型別：`packages/core/src/sync/protocol.ts`

在 `ServerVault` 加方法，旁邊放它用到的型別、上限常數（例如 `REPORTS_MAX`、`ACTIVITY_PAGE_MAX`），以及兩邊都要用的小工具（例如 `activityLimit`、`reportedPaths`）。Worker 的路由也從這裡 import，所以規則只寫一次。

- 方法的說明要寫清楚錯誤和邊界（重送、上限、誰不能呼叫），因為合約測試會照它寫。
- 新型別要從 `packages/core/src/sync/index.ts` 匯出給 app 用。
- 兩個實作都要用、但不是介面一部分的邏輯，放在 `sync/` 底下自己的檔案，例如 `activity.ts`（把變更事件轉成活動、合併儲存），避免記憶體版和 Worker 各寫一份。

### 2. 記憶體版伺服器：`packages/core/src/sync/memory-server.ts`

照合約實作。容易漏的地方：

- 每個寫入操作記下是誰做的；`asDevice`、`asIntegrationKey` 會用另一個身分開同一個筆記庫，新操作在那裡也要分得出身分（例如整合金鑰不能 `report`）。
- 檔案的內容都由 `store` 存，修改時間也在那裡記：預設是現在，也就是把這次當成 client 的寫入。伺服器自己改寫內容（`renameLinks`）時要傳入檔案原本的時間。Worker 的 `storeFile` 是同一條規則。筆記標題也在這裡從內容算出來。
- 縮圖不真的縮小圖片，回一張顏色由內容 hash 決定的 160×160 WebP（`plainThumbnail`）。哪些檔案沒有縮圖，由兩個實作共用的 `canHaveThumbnail`（`thumbnails.ts`）決定。
- 時間要用 `now` 選項給的時鐘（`clock()`），不要直接呼叫 `Date.now()`：app 和同步核心的測試用 `now` 把時間固定住。

### 3. HTTP client 與它的 parser：`packages/core/src/sync/http-server-vault.ts`

- 在 `apiPaths` 加路徑，並寫出 method 和回應。Worker 的測試也用 `apiPaths` 組網址。
- 新的錯誤代碼加進 `ErrorCode`（`protocol.ts`）和 `ERROR_CODES`；`moveError`、Worker 的 `STATUS_OF`（`answers.ts`）與 MCP 的 `refusal`（`mcp/notes.ts`）窮舉每一種，漏掉時型別檢查會報錯。
- 回應用 parser 讀（例如 `parseActivityPage`），遵守上面的相容規則。伺服器也要解析的請求內容，parser 放在這裡並 export（例如 `parseReport`），Worker 的路由 import 它，兩邊看到的格式才會一樣。
- 在變更事件加欄位時，`parseChangeEvent` 要讀它；`apiPaths.file` 這類網址參數也要帶上（`conflictOf` 是 query string）。

### 4. 包裝 `ServerVault` 的測試替身

`apps/web/src/adapters/fake-kushi-server.ts` 用物件實字把每個方法包一層（`guarded(inner.…)`）。漏掉新方法時 typecheck 會報錯；但現有方法多了選填參數時不會報錯（少接一個選填參數是合法的），要自己把它傳下去，PR #240 給 `create` 加 `options` 時就是這樣。

### 5. Worker 的路由：`apps/server/src/api/routes.ts`

一個資源要動好幾處，漏掉其中一個常常不會報錯，只會回 404，或要求錯的能力（Ability）：

- `VAULT_ROUTE`：把資源名稱加進正規表示式，不然是 404 `no_such_route`。
- `abilityFor`：決定需要讀取、追加還是寫入。預設是非 GET 就要寫入；`report`、批次讀取的 `notes` 和查連結的 `links` 是 POST 但只要讀取能力（例如只能讀的裝置（Device）也會回報同步狀態），所以特別列出來。
- `KEY_ROUTES`：整合金鑰能呼叫的路由。不在清單裡的都回 403，所以新路由預設不開放給整合金鑰；要開放就要想清楚，並寫進 ADR 0014 的範圍。`activity` 和 `report` 都沒開放。
- `PATH_RESOURCES`：資源用 `?path=` 指定單一檔案或目錄時才加，憑證的範圍會照那個路徑檢查。內容裡帶路徑的請求（例如回報）不會經過這個檢查，要在處理函式裡用 `this.reaches(vaultId, path)` 自己過濾（`report` 用 `reportedPaths`）。
- 每個改變筆記庫的呼叫都要把 `this.actor()` 傳給 Durable Object，活動紀錄才知道是誰做的；漏傳不會報錯，只會記成沒有人做。
- 從 Durable Object 拿到的資料需要帳號層級的資訊時（例如把 grant ID 換成裝置名稱），在路由這一層補上（`apps/server/src/api/activity.ts` 的 `namedActivity`），Durable Object 只知道一個筆記庫。

縮圖（`apps/server/src/api/thumbnails.ts`）由路由這一層做，Durable Object 只回答路徑上是哪個內容。Cloudflare Images 失敗時要分清楚兩種：和圖片本身有關的回 404 `no_thumbnail`，client 會記住；額度用完、逾時和不認得的錯誤回 503，之後再試。binding 把沒有代碼的錯誤回應也標成 9523（圖片解不開的代碼），所以 9523 還要看訊息。

MCP 的工具（`apps/server/src/mcp/`）不走 HTTP，直接呼叫 Durable Object。Durable Object 的方法簽名改了（例如多了 `actor`），這裡也要跟著改，並傳 `actorOf(grant.credential)`。

### 6. Durable Object：`apps/server/src/vault/vault-object.ts`

每個筆記庫一個 `VaultObject`，它的方法是 RPC，不實作 `ServerVault`，參數多了 `actor`。

- `files.text` 有文字的不一定是筆記：任務檔案和 Canvas（`.canvas`）的文字也存在這裡（`sync/kept-text.ts` 的 `isKeptAsText`），改了檔名的檔案也會帶著它。只給筆記的功能（搜尋、連結、批次讀取）要用路徑判斷（`isNote`、SQL 的 `A_NOTE`），不能只看有沒有文字。反過來，`text` 是 `null` 的 Canvas 也存在：改版前寫入的、超過筆記上限的、不是 UTF-8 的，內容在 R2。
- 連結索引（`links` 表）只記每篇筆記的連結寫了哪些**名稱**（`linkNameOf`），不記指到哪個檔案。所以 `mayLinkTo` 回答的是候選，可能比真的連到的多：由 client 讀候選的文字、照自己的檔案清單判斷（`notesLinkingTo`），它那邊還沒同步的新增、改名、刪除才會算對。
- 任務檔案和 Canvas 雖然是文字，舊版本只留 30 天（`sync/history.ts` 的 `forgetsOldText`，SQL 的 `PASSES`）。看的是版本存下時的路徑，記在 `history.passing`，加上現在的路徑：筆記改名成 Canvas，之前的版本照樣跟著檔案留著；Canvas 改名成筆記，之後也不再過期。檔案離開垃圾桶時，它所有的歷史一起刪掉（SQL 的 `LEFT_BEHIND`）；那個路徑現在有檔案，或垃圾桶裡還有從那裡刪除的檔案時不刪。
- `move` 改寫連結時可能要等 R2（讀 Canvas、存超過上限的改寫結果），所以它試一次、缺什麼就去拿、再從頭試一次：每一次都在同一個 transaction 裡重新檢查版本並完成所有修改，等待的時候沒有任何東西改到一半。
- 寫入變更紀錄都經過 `log()`。只有伺服器自己要用的欄位（例如 `delete` 的 `kind`）可以放進存下來的 JSON，`changesSince` 和即時推送用 `parseChangeEvent` 讀回存下來的 JSON，只留協定的欄位，所以這種欄位不能和協定的欄位同名。
- 新的資料要跟變更紀錄和回報一樣只留 90 天（見 ADR 0016）時，清理加進 `forgetOldChanges`：定期的 `purge` 會呼叫它，讀變更紀錄和活動紀錄前也會，只加進 `purge` 的話讀取時會讀到過期的資料。
- 寫入和建立時送上來的檔案內容先經過 `apps/server/src/api/files.ts` 的 `storeUpload`，才進 `create`、`write`；建立時要多帶的參數（例如 `conflictOf`）要加進 `Landing` 型別，筆記和附件（`createAttachment`）都要傳下去。

### 7. 需要的話加 migration：`apps/server/src/vault/migrations.ts`

要新的欄位或資料表時，在 `VAULT_MIGRATIONS` 後面加一步。只能往後加，不能改已經上線的步驟。註解寫下欄位的意思，以及舊資料沒有這個欄位時怎麼處理（例如加 `actor`、`at` 之前的變更不顯示在活動紀錄）。

### 8. 合約測試：`packages/core/src/sync/protocol-contract.ts`

伺服器的規則寫在這裡，記憶體版（`packages/core/src/sync/memory-server.test.ts`）和 Worker（`apps/server/src/api/protocol.test.ts`）都會跑。

- 測試需要的東西（另一台裝置、整合金鑰、裝置的顯示名稱）透過 `ProtocolHooks` 拿；新加一個 hook，兩個測試檔都要提供。Worker 那邊可能要先改測試工具，例如 `deviceNames` 要求 `apps/server/src/oauth/testing.ts` 的 `grantDirectly` 能替 grant 取裝置名稱（`metadata` 參數）。
- 這裡只用 `ServerVault` 的方法測，不能碰任何一邊的內部。

### 9. 只有 HTTP 才測得到的：`apps/server/src/api/protocol.test.ts`

`describe("over HTTP", …)` 底下（縮圖在自己的 `describe`）放合約碰不到的事：範圍與能力（筆記庫沒授權、整合金鑰、只能讀的 token）、伺服器略過不認得的內容、migration 前的舊資料、`purge` 的清理。

## 然後才是 client

上面做完，協定就加好了；用到它的 client 另外改，不在這份文件的範圍。app 的轉接器（Adapter）透過 `apps/web/src/adapters/remote-vault.ts` 的 `RemoteStatus` 把新操作提供給畫面；沒有 Kushi 伺服器的轉接器沒有這些操作，所以在 `RemoteStatus` 上是選填的。
