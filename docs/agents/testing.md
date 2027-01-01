# 測試

新功能和修 bug 都先寫一個會失敗的測試，看它變紅，再寫實作讓它變綠（TDD）。修 bug 時，那個紅燈的測試就是 bug 存在的證據，也是之後的回歸測試。

確認瀏覽器測試的紅燈時，設 `KUSHI_EXPECT_RED=1`，只跑新寫的測試：

```bash
KUSHI_EXPECT_RED=1 pnpm exec vitest run --project browser <測試檔> -t "<測試名稱的一部分>"
```

功能還沒做時，測試會一直等不存在的按鈕或欄位，每個紅燈要等滿 15 秒的逾時。設了它，每次等元素最多 1 秒，整個測試的逾時不變。看錯誤訊息指的是哪一行、在等哪個元素，確認是因為功能還沒做才紅：機器忙的時候，前面正常的步驟也可能超過 1 秒而紅在別的地方，這時拿掉它再跑一次。只在確認紅燈時用，實作之後確認變綠、`pnpm check` 和 CI 都不要設。

測試框架是 Vitest，設定在根目錄的 `vitest.config.ts`，一次跑所有套件的測試；哪些檔案進哪個 project 寫在 `scripts/test-projects.ts`，瀏覽器的 project 用 app 自己的 `apps/web/vite.config.ts` build。測試檔放在被測的檔案旁邊，命名為 `*.test.ts`（或 `*.test.tsx`），跑哪一種環境由所在的套件與目錄決定，不用另外標註。新增的套件如果有測試，把它的 `src/` 加進 `scripts/test-projects.ts` 的 glob，`scripts/test-projects.test.ts` 會檢查每個測試檔都只落在一個 project。型別層面的保證（例如漏處理一個 `_tag` 要編譯失敗）用 `// @ts-expect-error` 寫進測試，由 `pnpm check` 的型別檢查驗證。

測試依它要碰到什麼，分成三種環境：

## Node（不碰 DOM）

適用於 `@kushi/core`（`lib/`、`core/`、`editor/core/`、`sync/`、`workflows/`），以及 `scripts/`、`lint/` 裡的工具。

- 需要讀寫檔案的地方，傳入記憶體版本的轉接器，不碰真實的檔案系統。
- 有「對任何輸入都成立」的性質時，用 fast-check 寫 property test，而不是只挑幾個例子。編輯器純核心至少要有這幾條：
  - 任何檔案讀進來再存回去，每個 byte 都一樣，包括任意 Unicode、CRLF、行尾空白、沒有結尾換行。
  - 任何一次編輯，只有被碰到的那幾列會改變。
- 手感規則盡量寫在這一層驗證。它跑得快，也測得徹底。
- 流程（`workflows/`）從它的公開介面測看得到的行為：寫進檔案的內容、回報了什麼事（`tell`）。「顯示成哪一句話、按哪個按鈕」是 `app/` 的事，在瀏覽器測：把流程會回報的每一種情況列成一張表，比對整句文字、按鈕和通知的種類，不必打開整個 app（`apps/web/src/app/tasks/task-notices.test.ts`）。寫法見 `packages/core/src/workflows/canvas/canvas-session.test.ts`，它用的筆記庫、時鐘和「使用者做的事」在同一個目錄的 `canvas-testing.ts`。另一台裝置同時改了任務的情況見 `packages/core/src/workflows/tasks/saved-tasks.test.ts`。

## 伺服器（workerd）

適用於 `apps/server`：伺服器的 Worker 與 Durable Object。Vitest 的 `server` project 透過 `@cloudflare/vitest-plugin`，在部署時用的同一個 runtime（workerd）裡跑，用的是根目錄 `wrangler.jsonc` 描述的 Worker 與 binding，不連到 Cloudflare。`pnpm check` 和 CI 一定跑它。`pnpm check:fast` 只在這個分支改到它會載入的東西時才跑（`apps/server`、`packages/core` 除了 `workflows/`、共用設定，清單在 `scripts/server-tests.ts`），因為光是載入 Worker 就要十幾秒。

- 從 HTTP 這一層測：`import { exports as worker } from "cloudflare:workers"`，再 `worker.default.fetch("https://kushi.test/…")`。不要寫成 `exports.default`，TypeScript 會把它當成 CommonJS 而讀錯型別。
- Durable Object 裡面的事用 `cloudflare:test` 的 `runInDurableObject(stub, (instance, state) => …)`；`evictDurableObject(stub)` 讓物件下次被叫到時重新啟動（建構子會再跑一次，例如 SQLite 的 migration）。
- 儲存空間只在測試檔之間隔離，同一個檔案的測試共用：每個測試用自己的物件（`env.VAULT.idFromName(crypto.randomUUID())`）。
- `exports` 碰不到靜態檔（Workers Static Assets），所以「其他路徑交給 app 的靜態檔」不在這裡測。
- Cloudflare Images 的 binding（`IMAGES`）在測試裡是 miniflare 的本機模擬（用 `sharp` 縮小），`vitest.config.ts` 的 `remoteBindings: false` 保證不連真的服務。模擬不會給出 Images 的錯誤代碼，要測失敗就在 `handler.fetch` 的 `env` 換成替身，見 `apps/server/src/api/protocol.test.ts` 的 `imagesFailing`。
- `wrangler.jsonc` 打開了 `nodejs_compat`，因為 Agents SDK 的 MCP handler 要用 `AsyncLocalStorage`。伺服器自己的程式碼仍然不要用 Node API，用 Web 標準的 API。
- passkey 從 HTTP 這一層測：`apps/server/src/auth/testing.ts` 的 `softwarePasskey(alg)` 用 Web Crypto 在測試裡產生金鑰（含 ML-DSA），回應伺服器的 WebAuthn options，也能故意謊報 `alg` 或曲線。伺服器的程式碼沒有任何測試用的後門。註冊碼的測試值寫在 `vitest.config.ts` 的 `miniflare.bindings`。
- OAuth 與 API 從 HTTP 這一層測：`apps/server/src/oauth/testing.ts` 的 `signedInOwner()` 建好擁有者並登入，`authorize(owner, { access, vaults })` 走完授權頁和 PKCE 換 token，`api(token, …)` 呼叫 API。測試沒有網路：用全域 `fetch` 呼叫伺服器的程式（例如同步的 HTTP client、其他 MCP client），在 `beforeEach` 呼叫 `routeFetchToWorker()`，把對伺服器網域的 `fetch` 轉回 Worker。app 的 client ID metadata document 不用它：Worker 在程式內回應對自己網域這份檔案的 `fetch`（`answeringOwnDocuments`），見 `apps/server/src/oauth/clients.test.ts`。同步協定的合約（`describeProtocolContract`）透過 `@kushi/core/sync/http-server-vault.ts` 的 HTTP client 對 Worker 跑，見 `apps/server/src/api/protocol.test.ts`。上傳的大小上限（`@kushi/core/sync/limits.ts`）在測試裡調小，不必真的傳 100 MB：Worker 讀 `miniflare.bindings` 的 `TEST_SIZE_LIMITS`，記憶體伺服器用 `createMemoryServerVault(seed, { limits })`，合約從 `ProtocolHooks` 的 `limits` 知道是多少。MCP 的 `read_file` 給出內容的上限（`apps/server/src/mcp/files.ts` 的 `READ_LIMITS`）也一樣，在 `miniflare.bindings` 的 `TEST_READ_LIMITS` 調小。
- 整合金鑰從 HTTP 這一層測：`apps/server/src/access/testing.ts` 的 `createIntegrationKey(owner, { name, vaults, abilities })` 用帳號頁的路由建立金鑰（回應裡有完整金鑰），`call(key, method, path, body?, headers?)` 拿它當 bearer 呼叫 API。見 `apps/server/src/access/integration-keys.test.ts`。
- 診斷紀錄（Diagnostic Log）用 `apps/server/src/diagnostics/testing.ts` 的 `captureLog()` 測：它接管 console，`lines` 是印出的每一行，`events()` 是其中伺服器自己的請求事件，`fromDevices()` 是裝置送來的；事件在回應之後才寫，所以用 `await log.settled(筆數)` 等。寫法見 `apps/server/src/diagnostics/request-log.test.ts`；新的路由或 MCP 工具加進那裡的隱私測試。伺服器以外的程式用 `@kushi/core/sync/diagnostics/index.ts` 的 `createMemoryRecorder({ clock })`，記下的事件在 `events`。app 從操作到伺服器收到的事件，用 `renderApp` 的 `diagnostics` 選項和假伺服器的 `server.diagnostics()` 測，寫法見 `apps/web/src/app/diagnostics.test.tsx`；每台裝置用自己的 IndexedDB 名稱和鎖。
- MCP 從 HTTP 這一層測，用 MCP SDK 自己的 client：`apps/server/src/mcp/testing.ts` 的 `registerMcpClient()` 透過動態用戶端註冊（dynamic client registration）取得 client 身分，交給 `authorize(owner, consent, client)` 換 token，`mcpClient(token)` 連上 `/mcp`，`parsed(result, schema)` 用 zod 讀工具回傳的 structured content。見 `apps/server/src/mcp/mcp.test.ts`。

## 瀏覽器（Vitest browser mode + Playwright）

適用於 `apps/web`（`editor/view/`、`adapters/`、`app/`）和需要真實 DOM 的元件，用來驗證輸入事件和渲染。jsdom 模擬不出輸入法組字、選取範圍和版面，所以這一層不用 jsdom。

新的瀏覽器測試，如果測的不是輸入、游標、版面、觸控、輸入法或真的檔案儲存，要寫明為什麼 Node 測不到。測得到就寫在 `packages/core`；Canvas、發布和任務的流程已經在 `workflows/`，直接在那裡加測試；別的流程還在 `app/` 時，先搬過去。

### Chromium 與 Firefox

`pnpm check` 只在 Chromium 上跑瀏覽器測試。CI 另有一個 `firefox` job，在 Firefox 上再跑一次（分給 6 台機器，見下面的「CI 怎麼分機器」），因為除了本機模式，編輯器和 PWA 外殼在 Firefox 上也要能用。兩個瀏覽器一起跑會讓 `pnpm check` 慢上好幾倍，所以本機的 `pnpm check` 不跑 Firefox，只在 push 之前把自己新增或改過的瀏覽器測試檔拿到 Firefox 上跑一次。瀏覽器由環境變數 `KUSHI_TEST_BROWSER` 決定（`chromium` 或 `firefox`，預設 `chromium`），設定在 `vitest.config.ts`。

Chromium 預設用 Playwright 裝的那一個。裝不起來的地方，把 `KUSHI_CHROMIUM_PATH` 設成機器上已經有的 Chromium 執行檔，測試就用它跑；版本跟 repo 指定的不同，所以以 CI 的結果為準。

先裝一次 Firefox，再設環境變數，指定要跑的測試檔（不指定就是整套，本機要好幾分鐘）：

```bash
pnpm exec playwright install firefox
KUSHI_TEST_BROWSER=firefox pnpm exec vitest run --project browser apps/web/src/editor/view/editor.line-end.test.ts
```

PowerShell 寫成 `$env:KUSHI_TEST_BROWSER = "firefox"; pnpm exec vitest run --project browser <測試檔>`，跑完用 `Remove-Item Env:KUSHI_TEST_BROWSER` 清掉。雲端環境的裝法見 `CLAUDE.md` 的 First-time setup。在 Firefox 上測試檔一次跑一個：同時跑好幾個檔時，Firefox 偶爾會漏掉滑鼠拖曳。

寫測試時要讓兩個瀏覽器都成立：

- **滑鼠**：用 `apps/web/src/editor/view/testing.ts` 的 `mouse`（`down`、`move`、`up`、`click`、`doubleClick`、`wheel`，可帶 Shift 等修飾鍵；`move` 可以指定中間經過幾個點）。雙擊用 `doubleClick`，不要連續呼叫兩次 `click`：機器忙的時候兩次會隔超過 0.5 秒，app 就不當成雙擊。它透過 Vitest 的自訂 command（`scripts/browser-commands.ts`）呼叫 Playwright 的 `page.mouse`，兩個瀏覽器都會送出 trusted event。座標用測試裡 `getBoundingClientRect` 量到的值，不用自己加上 iframe 的位移。不要用 CDP 的 `Input.dispatchMouseEvent`。
- **量文字的位置**：先 `await fontsLoaded()`（`testing.ts`）再量。網頁字型用到才下載，還沒到時文字用別的字型排，前後量到的寬度會不一樣。
- **動畫**：測試預設是減少動態（`vitest.config.ts` 的 `reducedMotion`），開合都直接切換，不用等。要測動畫本身時，先呼叫 `testing.ts` 的 `showMotion()`：動畫會慢到 60 秒，再用 `holdMotion(比例)` 停在途中量，用 `finishMotion()` 走完；按東西用 `mouse`、鍵盤或元素的 `click()`，因為 Playwright 的點擊會等元素停下來。只需要照真的速度播時用 `showMotion({ slowly: false })`。
- **截圖**：用 `vitest/browser` 的 `page.screenshot({ element, save: false })`，不用 CDP 的 `Page.captureScreenshot`。
- **剪貼簿**：用 `userEvent.copy()`、`userEvent.paste()`。自己建的 `new ClipboardEvent(…, { clipboardData })`，Firefox 會忽略 `clipboardData`；真的要自己發事件，就用 `Object.defineProperty` 把資料設在事件上。
- **真剪貼簿要用 `withClipboard`**：瀏覽器只有一個剪貼簿，好幾個測試檔同時在跑，一個測試複製之後、貼上之前，可能被別的檔案的複製蓋掉。所以碰真剪貼簿的測試（`userEvent.copy()`、`cut()`、`paste()`，或其他寫入真剪貼簿再讀回的做法）要把整段從第一次複製到最後一次貼上包在 `testing.ts` 的 `withClipboard(async () => …)` 裡。它向 Node 端取一把鎖（`scripts/browser-commands.ts`，各測試檔共用同一個 Node 程序，鎖才能跨檔案），執行完不論成敗都釋放；測試逾時、裡面的程式一直沒結束時，測試結束時也會釋放。持有鎖的只有那一段，其他測試檔照樣平行跑。只 mock `navigator.clipboard`，或只用事件本身的 `clipboardData`（自己發的 `ClipboardEvent`）的測試不需要。
- **計算後的樣式**：不要比對 Chromium 序列化出來的字串。`font-family` 用 `testing.ts` 的 `fontFamilies` 比對字型名稱（Firefox 不加引號）；長度用 `toBeCloseTo`（Firefox 把字級捨入到 1/60 px）；Firefox 不支援的屬性（例如 `text-spacing-trim`）用 `CSS.supports` 決定預期值。

### 介面語言

測試一律從繁體中文開始，不看機器的語言：`apps/web/src/test-language.ts` 在每個測試之前設好。要看別的語言，在 render 之前呼叫 `apps/web/src/lib/i18n/testing.ts` 的 `showIn`，只影響這個測試：

```ts
await showIn("ja");
await renderApp("/settings");
```

照介面文字找元素時直接寫出那句中文，不要 import 訊息來比對：那樣翻譯寫錯了也會過。每句都有翻譯、變數對得上，由 `pnpm check:static` 檢查，不用另外寫測試；`showIn` 用來驗證版面放得下、字型，和依語言而不同的行為。畫面上有沒有漏翻的字，用 `apps/web/src/app/language-testing.ts` 的 `otherLanguageIn()` 找，可以傳入選擇器只看一部分；測試的筆記庫內容要用同一種語言寫，才不會被當成漏翻：

```ts
expect(await otherLanguageIn()).toEqual([]);
```

### 手機尺寸的測試

`browser` project 的測試一律從電腦的視窗（1280×800）開始，設定在 `scripts/test-projects.ts`。手機版面看的是寬度，觸控尺寸看的是指標（設定頁的「操作方式」是「自動」時），兩者分開模擬，都用 `apps/web/src/app/testing.tsx` 的函式：

- `showOnPhone()`：視窗換成 390×844，也可以給別的尺寸，例如 `showOnPhone(320, 640)`。整個檔案都測手機時寫成 `beforeEach(() => showOnPhone())`。`showOnComputer()` 換回電腦的視窗，用來測寬度跨過 720px。不用自己還原：`test-setup.ts` 在下一個測試前換回來。
- `emulateTouchScreen()`：讓 `pointer: coarse` 成立，`<html>` 也就有 `data-touch`，量 44px、16px 時用，測試結束時自動還原。它走 CDP，測試標 `runIf(inChromium)`。`touchDrag(起點, 終點)` 用一隻手指拖曳，`touchTap(點, 按住幾毫秒)` 用一隻手指點一下或長按，都只能在 Chromium 跑；滑鼠的拖曳用 `mouse`，兩個瀏覽器都能跑。
- **鍵盤**：`showKeyboard(看得到的高度, 往下移多少)` 模擬鍵盤升起：視窗大小不變，只有 `visualViewport` 變矮。把整個視窗變矮的瀏覽器用 `showOnPhone(390, 高度)`，兩種都要測。`canBeTapped(元素)` 檢查元素完整落在鍵盤上方、沒有被別的東西蓋住；要捲動才看得到的，先 `scrollIntoView`。
- **安全區**：`showSafeAreas({ top: 47, bottom: 34 })` 給畫面瀏海與底部橫條，直接設 `--safe-*`，兩個瀏覽器都能跑。`env()` 本身有沒有讀到，自己開 app 時用 CDP 的 `Emulation.setSafeAreaInsetsOverride` 看。
- **系統返回**：呼叫 `renderApp` 回傳的 `router.history.back()`。Android 的返回鍵先關對話框、iPhone 滑動返回的動畫、真的鍵盤（升起的動畫、iPhone 自己怎麼移動畫面、鍵盤上方的候選字列）、手機輸入法的組字與真的安全區模擬不出來，要在真機上確認。

寫法見 `apps/web/src/app/note-menu-phone.test.tsx`（底部面板）和 `apps/web/src/app/phone-pages.test.tsx`（換頁、「‹」、44px）、`phone-typing.test.tsx`（鍵盤升起時打字）和 `safe-area.test.tsx`。手機打字後頂列會淡出、點不到，測試要先用 `mouse.move` 讓它回來。

### 只能在 Chromium 跑的測試

透過 CDP 驅動瀏覽器的測試只能在 Chromium 跑：輸入法組字（`Input.imeSetComposition`、`Input.insertText`）、裝置像素比（`Emulation.setDeviceMetricsOverride`）、實際用到的字型（`CSS.getPlatformFontsForNode`，用 `testing.ts` 的 `drawnFonts`）。`editor.perf.test.ts` 的時間關卡也只在 Chromium 跑（見下面的「編輯器的效能關卡」）。這些測試用 `testing.ts` 的 `inChromium` 標記，寫成 `test.runIf(inChromium)(…)` 或 `describe.runIf(inChromium)(…)`，在其他瀏覽器上會顯示為 skipped。判斷目前是哪個瀏覽器只寫在 `inChromium` 一處，測試裡不要自己再判斷一次。

用到路由的畫面，測試時用 `apps/web/src/app/testing.tsx` 的 `renderApp(路徑, 筆記庫來源)` render 整個 app：它用 `createMemoryHistory` 建一個新的 router，不碰真的 `window.location`，每個測試也不共用同一個 router。筆記庫來源用 `apps/web/src/adapters/fake-vault-source.ts` 的 `fakeVaultSource`：給 `start` 就直接打開那個筆記庫（上次開的、權限還在），不給就從筆記庫清單開始，清單上有哪些電腦上的目錄（`folders`）、瀏覽器能不能開本機目錄（`canOpenFolders`）都由測試決定。「開啟電腦上的目錄」打開的是記憶體筆記庫（`packages/core/src/core/vault/` 的 `createMemoryVault`，或內含範例筆記的 `createSampleVault`），不碰真的目錄選擇器，打開之後它也會出現在清單上；在清單上點一個目錄得到什麼（許可、拒絕、目錄已經不在）也由測試決定。要用真的本機模式（`localVaultSource`），目錄用 OPFS 的 handle，目錄選擇器傳入假的函式，記憶用 `inMemoryHandleMemory()`，寫法見 `apps/web/src/app/vault-list.test.tsx`。要模擬在 Kushi 外面（Obsidian、git）新增、修改或刪除檔案，用記憶體筆記庫的 `writeOutside(路徑, 內容, 修改時間)`（修改時間選填，不給就是現在）、`deleteOutside(路徑)`；要讓 app 重讀目錄樹和打開的筆記（回到 Kushi），再發一個視窗的 `focus` 事件。寫法見 `apps/web/src/app/vault.test.tsx`、`apps/web/src/app/coming-back.test.tsx`。

同一個瀏覽器裡先後跑的測試檔共用 localStorage 和 sessionStorage，所以 `browser` project 的共用設定 `apps/web/src/test-setup.ts` 在每個測試開始前清空它，測試檔不用自己清。它比測試檔自己的 `beforeEach` 先跑，在那裡存的設定會留著；要測「下次打開還記得」，存和讀寫在同一個測試裡。別的檔案留下的狀態造成的失敗，兩個檔案平行跑時看不到，加 `--no-file-parallelism` 讓它們依序跑才會重現。

側欄預設是筆記清單。在目錄樹裡操作的測試，先在 `beforeEach` 呼叫 `testing.tsx` 的 `showFileTreeIn(筆記庫名稱…)`，讓這台裝置記得這些筆記庫用目錄樹。筆記清單的測試要讓筆記有不同的修改時間，用 `writeOutside` 的第三個參數一篇一篇放進去；之後的寫入要跟著 `createManualClock` 走，把它的時間傳給 `createMemoryVault`，寫法見 `apps/web/src/app/note-list.test.tsx` 的 `vaultWith`。

遠端模式（Kushi 伺服器）的畫面用 `apps/web/src/adapters/fake-kushi-server.ts` 的 `fakeKushiServer({ vaults })` 測：它是記憶體版的伺服器，有 OAuth 端點（會檢查 PKCE、client ID、redirect URI）、筆記庫清單和記憶體版的筆記庫（`createMemoryServerVault`），並記下 app 讀過哪些檔案（`reads()`）。`withKushiServer(本機來源, { fetch: server.fetch, openVault: server.openVault, … })` 接上它；登入時 app 把瀏覽器送去的網址交給 `server.approve(網址)`，拿回伺服器導回 app 時帶的 query，再當成 `callback` 開下一次 app。要模擬另一台裝置的修改，直接寫 `server.vault(名稱)`。頂列平常不顯示同步狀態，「同步中」也要等一段時間才出現，所以等同步完成用 `testing.tsx` 的 `syncState()`（`"Synced"`、`"Syncing"`、`"Offline"`…，馬上反映），不要等頂列的文字；要看頂列的「同步中」，把 `createManualClock` 往前推 2 秒。寫法見 `apps/web/src/app/server-mode.test.tsx`。

筆記庫轉接器的共同規格寫在 `packages/core/src/core/vault/vault-contract.ts`，每個轉接器的測試都呼叫 `describeVaultContract` 跑一次。有擴充能力（Extended Capabilities）的轉接器，另外呼叫 `packages/core/src/sync/capabilities-contract.ts` 的 `describeCapabilitiesContract`，轉接器沒有的能力那一段會跳過。File System Access 轉接器用 OPFS（`navigator.storage.getDirectory()`）的 handle 測，Chromium 和 Firefox 都能跑。

電腦上的目錄同步（Local Copy）的測試讀寫真的檔案，機器忙的時候會慢好幾倍，所以不要用固定時限等同步的結果：`expect.poll` 預設只等 1 秒，固定的 `setTimeout` 也一樣是在猜（#395）。改成等 app 自己發出的訊號，等到了再斷言一次：`apps/web/src/adapters/local-copy-testing.ts` 的 `synced(vault)` 等同步完成，`until(vault, 條件)` 在同步狀態每次改變時重新檢查；`local-copy.test.ts` 的 `idle(folder, ...tabs)` 等到沒有分頁在同步、也沒有東西待送。真的卡住時由測試本身的逾時擋下。別的程式改了目錄之後，也不要等定時查看：下一次查看至少隔上次耗時的十倍，又要連續兩次看到一樣才同步，查看一慢就要等好幾秒，還可能剛好落在測試的兩次寫入之間。寫完再讓它立刻看一次（`local-copy.test.tsx` 的 `lookNow`）；要測的就是定時查看時，用假的時鐘（#463）。等畫面換成新的（例如從伺服器換到電腦上的目錄）時，先確認舊的已經在畫面上再記下來比對：登入在第一次 render 之後還會繼續，太早記下會是「沒有」，第一個出現的畫面就被當成換好了，接著的點擊都落在快要消失的畫面上（#778）。懷疑測試靠時限過關，就在暫時的 `test-setup.ts` 讓 `FileSystemFileHandle.prototype` 的 `getFile`、`createWritable`、`move` 每次多等幾十毫秒，比把 CPU 負載拉高更容易重現。

中文輸入法的測試方法另外寫在 [editor-input.md](editor-input.md)。

### 編輯器測試：snapshot、`settled()` 與自動檢查

編輯器的行為照 [ADR 0010](../adr/0010-drive-the-editor-with-real-input-observe-with-snapshots.md) 驗證：用真實輸入操作，用語意快照（snapshot）觀察。工具都在 `apps/web/src/editor/view/` 的 `snapshot.ts` 與 `testing.ts`：

- **操作**：鍵盤用 `userEvent`，滑鼠用 `testing.ts` 的 `mouse`，組字用 CDP（見 [editor-input.md](editor-input.md)）。不要直接呼叫 `applyEditIntent` 或自己改模型，那會跳過最容易壞的輸入層。
- **等**：每次輸入之後 `await view.settled()`。它在組字結束並對齊回模型、改到的行畫完、最後一個 `selectionchange` 處理完時 resolve，已經穩定時下一個 microtask 就 resolve。它不等圖片載入，也不等連結建議的搜尋，要等這些時另外等。不要用 `setTimeout` 或重試迴圈猜要等多久。
- **長迴圈**（long loop）：送超過幾十次輸入的迴圈（逐欄 `placeCaret`、一路按方向鍵），用 `testing.ts` 的 `whileRunning(signal, steps)` 走每一步，`signal` 取自測試 context（`async ({ signal }) => …`）。測試逾時，Vitest 會 abort 這個 `signal`，迴圈在下一步之前就丟錯停下；不用它的話，逾時後迴圈還會繼續送輸入，打進後面的測試，一個逾時變成好幾個失敗。要送很多次同一個鍵時，用 `userEvent.keyboard` 的重複語法（例如 `{ArrowRight>10/}`）一次送一批，減少與瀏覽器之間的往返；每一批也要經過 `whileRunning`。已經送出的一批停不下來，逾時後整批還是會打進後面的測試，所以一批要小（十個左右）。每送一次就要檢查一次、不能整批送的（例如每按一個方向鍵就量一次版面），一次一個鍵或一次點擊各是一趟往返，高負載下（三份 `pnpm check` 同時跑，16 核 load 約 40）一趟可能要到 750ms，十幾二十趟就超過 Vitest 預設的 15 秒；這種測試給 `testing.ts` 的 `ONE_CALL_AT_A_TIME_TIMEOUT_MS` 當逾時，並在測試上方註明送幾次（#139）。
- **觀察**：`snapshotOf(view)` 從 DOM 讀出畫面實際顯示的東西：每一行的原文、種類、是否顯示原文、行內 span、展開的連結、嵌入，加上選取範圍、是否在組字、連結建議的狀態。斷言寫在 snapshot 上，不要自己用 `querySelector` 找 class。它只讀編輯器寫的結構與屬性，不讀 computed style，所以 Chromium 與 Firefox 讀到的一樣；字型、符號是否真的藏起來這類外觀，交給截圖與版面測試。
- **一致性檢查**（consistency check）：`checkConsistency(view)` 比對畫面與模型應該渲染出的樣子，回傳不一致的清單（一致時是空陣列）；`formatMismatches` 把清單寫成訊息，最多列 5 筆。
- **自動檢查**：`testing.ts` 的 `unmountAll` 在拆掉每個 `mountForTest` 的編輯器之前，先等它 `settled()`，再跑整篇的一致性檢查，有不一致就讓測試失敗。所以一個測試弄壞了它沒斷言的行，也一樣會紅。測試檔都在 `afterEach` 呼叫它，不用另外寫；效能與 DOM 改動數測試在量測期間不呼叫任何檢查，量完後由它檢查一次。

### 編輯器的效能關卡

效能關卡不用絕對毫秒當門檻。同樣的程式碼，在舊電腦、模擬執行的瀏覽器、忙碌的 CI runner 上可能慢好幾倍，在很快的開發機上又可能把「每次輸入整篇重來」的退步放過，所以「16ms 內」這種數字在不同機器上會得到不同結論。改由三種任何機器都得到同樣結論的關卡守門，各抓不同的退步：

- **DOM 改動數**（`editor.dom-changes.test.ts`，在 `pnpm check` 裡）：證明每次輸入的工作量跟筆記長度無關。同一個輸入，在一萬字的長筆記（`LONG_NOTE`）和局部內容相同的短筆記（`SHORT_NOTE`，同樣的開頭加兩個 section）上做，游標放在同一個 section 的同一個位置，兩邊只差在長度。用 `MutationObserver` 數新增、移除的節點數，加上文字與屬性的改動數，兩邊要完全相等；游標以外的行，元素在輸入前後還是同一個物件。它抓的是「多畫了」：每次輸入重繪整篇或重繪不相干的行。改動數在任何機器上都一樣，所以沒有門檻要調，Chromium 與 Firefox 都跑（組字依賴 CDP，只在 Chromium）。失敗訊息列出兩邊的改動數、多出來的改動，以及被重繪的行。
- **50ms 上限**（`editor.perf.test.ts`，在 `pnpm test:perf` 裡，不在 `pnpm check` 裡，只在 Chromium）：一萬字筆記裡每個情境的 p95 小於 50ms，只擋任何機器上都看得出來的災難性退步。`[[` 在一萬與十萬個檔案時打字的情境也只受這個上限約束：照 ADR 0006，第一個字母幾乎符合所有名稱，搜尋本來就隨檔案數增加，超過上限就是該換二字索引的訊號。三千行的筆記裡，打字和收合一個標題也是 50ms；一次收合整份清單或全部標題的上限是 100ms，因為大部分時間是瀏覽器把幾千行從畫面拿掉，隨行數增加，在 CI 較慢的機器上本來就會超過 50ms（#728）。
- **版本比較**（`pnpm perf:compare`，見下面）：同一台機器上交錯量測錨點版本與目前的版本，超過 1.2 倍就失敗。它抓的是 DOM 改動數看不到的變慢，例如每次按鍵重新解析整篇，或一點一點累積的退步。

50ms 上限雖然只擋災難性的退步，量的仍是絕對毫秒：好幾個 agent 同時在一台機器上跑瀏覽器測試（load 6 到 10）時，它偶爾會紅，每次是不同的情境，同一份程式單獨跑又會通過（#139）。`pnpm check` 紅了應該代表程式真的壞了，所以時間關卡不放在 `pnpm check`，改由 `pnpm test:perf` 跑：Vitest 的 `perf` project 收 `apps/web/src/` 底下所有的 `*.perf.test.ts`，在瀏覽器裡跑，`node` 與 `browser` 兩個 project 都排除它們，`pnpm check` 只跑 `node`、`server`、`browser` 三個 project。之後在 app 裡新增的時間關卡只要把檔名取成 `*.perf.test.ts`，不必改設定或 check 腳本（放在別的套件就要先在 `scripts/test-projects.ts` 把它加進 `perf` project）。CI 在動到編輯器的 PR 上由 `perf-compare` workflow 跑 `pnpm test:perf`（見下面的「版本比較」）；Firefox job 跑的是 `browser` project，本來就不含時間關卡。跟機器無關的 DOM 改動數關卡留在 `pnpm check`。

Canvas 也照這個分法，用同一份大型 Canvas（`apps/web/src/app/canvas-testing.ts` 的 `openBigCanvas`）：`canvas.dom-changes.test.ts` 在大型 Canvas 和只有同一個局部的小型 Canvas 上移動、縮放一步，新增、移除、改動的卡片、群組與連線要完全相等，在 `pnpm check` 裡；`canvas.perf.test.ts` 量每一層的移動、縮放和換層，p95 小於 50ms，在 `pnpm test:perf` 裡。拖曳也在這兩份裡：拖一張時其他卡片的 DOM 不變；拖一張每次移動小於 50ms，一次拖一個群組的 175 張小於 100ms，選取它們拖或拖群組的名稱都一樣。拉連線時所有卡片、群組和連線的 DOM 都不變，放開只多一條；拉連線、滑鼠在上面移動（要找出指到哪一條線）每次小於 50ms。編輯文字卡片也是：從新增到結束，其他卡片的 DOM 不變；每打一個字小於 50ms。

長、短筆記的**時間比值**關卡延後到 #108：現在的編輯器每次輸入本來就有隨長度增加的工作（強制排版、對所有行的查詢），長短比已經在 2 倍左右，分不出現況和「每次重新解析整篇」這類退步，要等這些工作去掉後再上。

時間量的是主執行緒的工作，不是「按鍵到下一個 frame」：從事件的 `timeStamp` 量到編輯器處理完並強制排版，加上後續 `selectionchange` 的工作（詳見 `apps/web/src/editor/view/performance-testing.ts`）。新增效能情境時，能在長、短筆記同一個位置做的輸入，加進 `editor.dom-changes.test.ts`，並在 `editor.perf.test.ts` 加上 50ms 上限；只隨別的東西（例如檔案數）增加的情境，只用 50ms 上限。

最糟情況（worst case，`WORST_CASES`，在 `packages/core/src/editor/core/performance-testing.ts`）是一行或一個區塊大到極端的筆記：幾千字的單一長行、五層清單與三層引用、一百列表格、每幾個字就有連結或粗體的段落、一千行的 code block。每種都有長、短兩則筆記，由同一種 section 組成（短的兩個 section，長的至少五個、一萬字以上），在 section 裡同一個位置打字，跑 DOM 改動數與 50ms 上限。單一長行每次輸入會重新算繪整行，成本隨行長增加是設計上接受的，所以 DOM 改動數只比長短筆記（同一行）是否相等、其他行是否不變。

### 效能關卡紅了：錄 Chromium trace

效能測試紅了、想知道時間花在哪裡時，設 `KUSHI_TRACE=1` 再跑一次：

```sh
KUSHI_TRACE=1 pnpm test:perf apps/web/src/editor/view/editor.perf.test.ts -t "typing in the middle"
```

每個情境量測樣本的期間（暖身之後）錄成一個 Chromium trace（追蹤記錄），存到 `.vitest/traces/<測試檔>--<測試名稱>.json`（git 忽略這個目錄），路徑印在輸出裡。同一個測試錄第二次時，檔名加上 `-2`、`-3`。錄 trace 時測試檔一次只跑一個，因為 trace 錄的是整個瀏覽器；只能在 Chromium 錄，搭配 `KUSHI_TEST_BROWSER=firefox` 會直接報錯。沒設 `KUSHI_TRACE` 時不錄，量測方式和耗時都不變。

錄 trace 的是 `performance-testing.ts` 的 `traced`，`workSamples`（以及用它的 `workPerInput`）已經包好。新的效能情境沿用這兩個就自動有 trace；自己寫量測迴圈的，把迴圈包進 `traced(…)`。

找一次輸入做了哪些事：

1. 打開 Chrome DevTools 的 Performance 面板，把 trace 檔拖進去（或按「Load profile」）。
2. **Timings** 軌道上每個 `input: keydown`（或 `compositionend`、`paste`）是一個樣本算進去的時間：從事件建立到編輯器處理完並強制排版；`input: selectionchange` 是後面的 selectionchange 工作。點一個，下方的 Summary 會列出那段時間裡腳本、排版、繪製各花多少。
3. 在 **Main** 軌道把那段時間拉大，看 `Event: beforeinput` 等事件底下的呼叫堆疊；Bottom-Up 分頁依函式加總，最容易看出是哪個函式或是 Recalculate Style、Layout 吃掉時間。
4. 跟一個沒有退步的版本（例如 `main`）各錄一份比較，差在哪裡通常一眼就看得出來。

## CI 怎麼分機器

`.github/workflows/check.yml` 把檢查分給 10 台機器同時跑，目標是從 push 到全部跑完 5 分鐘左右：

| Job        | 台數 | 指令                                                                        | 部署要等它 |
| ---------- | ---- | --------------------------------------------------------------------------- | ---------- |
| `check`    | 1    | `pnpm check --no-browser`：瀏覽器測試以外的全部步驟，包括 Node 和伺服器測試 | 要         |
| `chromium` | 3    | `pnpm check --browser-shard <第幾片>/3`：Chromium 的瀏覽器測試              | 要         |
| `firefox`  | 6    | 同上，分成 6 片，在 Firefox 上跑                                            | 不用       |

- 另有一個 `required` job，只看 `check` 和全部 `chromium` 是不是都成功。`main` 的規則只要求它，所以改分片數量時不用改規則，見 [security.md](../security.md)。
- PR 改到 `pnpm-lock.yaml` 時，另一個 workflow `audit.yml` 檢查套件的已知漏洞，不是合併的條件。
- `check` 和 `chromium` 加起來就是本機的 `pnpm check`。這兩個參數是給 CI 用的，本機照常跑 `pnpm check:fast` 和受影響的測試。
- Vitest 依檔案路徑的雜湊分片，不看時間，所以各台不會一樣久。`chromium` 和 `firefox` 的 log 列出每個測試檔花的時間。
- 一台跑測試超過 7 分鐘時，CI 結果頁會出現「Slow tests」提醒，不算失敗；到 10 分鐘就會被停掉而失敗。看到提醒時，先考慮照時間分片，再考慮加機器（改 `check.yml` 的 `matrix.shard`，總片數會跟著變）。
- GitHub 免費方案同時最多跑 20 台，所以第三個 PR 同時跑 CI 時會排隊。

## 測試偶爾失敗

這一節講的是偶爾失敗的測試（flaky test）：在 CI 上偶爾紅、重跑又綠，本機還重現不出來。CI 會自動重試並把每一次不穩記到 issue 上（見下面的「CI 自動重試與記錄」）；要修的時候，這種測試很容易花很久都重現不出來，所以先給自己 15 分鐘，時間到了就換個做法，讓下一次失敗留下證據。診斷做了兩輪還沒找到原因，就改用別的方式測同一個行為（見「兩輪診斷的上限」）。

`pnpm check` 的某一步超時（每一步上限 10 分鐘，CI 的每一台也一樣，可以用環境變數 `KUSHI_CHECK_LIMIT_MINUTES` 調整）代表它卡住了或太慢，不是測試紅了：去看報告印出的、停掉時正在跑的測試檔。

### CI 自動重試與記錄

- **只在 CI 重試一次。** 測試在 CI 失敗時，Vitest 會再跑它一次（`scripts/test-projects.ts`，看 `CI` 環境變數）。重試後通過，就判定為不穩，job 不紅；重試後還是失敗，就當成真的壞了，job 照樣紅。本機的 `pnpm check` 不重試，改壞的東西在本機一定看得到。效能關卡（`perf` project）不重試。
- **每一次不穩都留下紀錄。** `check.yml` 裡跑測試的每一台機器跑完後，「Record flaky tests」步驟（`scripts/flaky/record.ts`）把不穩的測試列在 job summary，並用測試全名找標了 `flaky` 的 issue：
  - 有 open 的 issue：在 issue 留言。
  - issue 已經關掉：重新打開再留言，不另開新的。
  - 沒有 issue：開一個「測試：…」issue，標上 `needs-triage` 和 `flaky`，第一筆紀錄寫在留言裡。
- **每筆紀錄**附上 run 連結、branch、commit、瀏覽器、測試耗時（含重試）、當時的 load average 與核心數、錯誤訊息、失敗的行號和截圖 artifact 的連結。行號只列 repo 裡的檔案，最裡面的在前，所以在 helper 裡失敗時，也看得到是測試的哪一行呼叫它。同一個測試在 Chromium 和 Firefox 的紀錄記在同一個 issue，留言寫明是哪個瀏覽器。
- **重試後仍失敗時，指出已知的不穩紀錄。** 失敗的測試有對應的 `flaky` issue（open 或 closed）時，job summary 寫出「這個測試有已知的不穩紀錄：#N」，CI 也在那個 issue 留一筆「重試後仍失敗」的紀錄；issue 維持原本的狀態，關掉的不會重新打開。比對不到 issue 就什麼都不做，失敗本身已經讓 job 紅了。
- **CI 不決定要修哪些。** 不管累積幾筆，CI 都不會把 issue 改標 `ready-for-agent`，留在 `needs-triage` 等討論（見下面的「什麼時候修」）。自動接 issue 的 agent 才不會在討論之前就動手。
- **修好後復發，回到討論。** 被重新打開的 issue 還標著 `ready-for-agent` 的，換回 `needs-triage`；被人改標成別的（例如 `ready-for-human`）不會動。
- 記錄這一步出錯（例如 GitHub API 失敗）只印警告，不讓 job 紅。

比對靠寫在 HTML 註解裡的標記，在 GitHub 上看不到，編輯 issue 時不要刪掉：

- issue 內文裡的 `<!-- kushi-flaky-test: <測試全名> -->`，標出這個 issue 追的是哪個測試。測試全名是從 repo 根目錄算起的測試檔路徑，接著 describe 與測試名稱，用 `>` 連起來，不含瀏覽器，例如 `apps/web/src/app/sign-in.test.tsx > sign-in > redirects after signing in`。同一個原因造成好幾個測試不穩時，一個 issue 可以放好幾行標記，每個測試一行；但一個測試只放在一個 issue。手動開的不穩 issue 也要加上標記和 `flaky` label，CI 才不會再開一個重複的。測試改名或搬檔時，也要更新標記。
- CI 留言開頭的 `<!-- kushi-flaky-record: flaky -->`（重試後仍失敗的紀錄是 `failed`），討論時用來數 CI 記了幾筆，人寫的留言不算在內。本機觀察的開頭是 `<!-- kushi-flaky-record: local -->`，也不算在內。

所以 CI 紅了，先看是哪個測試：重試後還紅，job summary 又沒指出不穩 issue，是真的壞了，照一般的 bug 處理；summary 指出了 issue，先讀 issue 裡以前的紀錄，判斷是又不穩了還是這次的改動弄壞的；只是重試後才過，不用另外做什麼，紀錄已經在 issue 上。修不穩的測試時，issue 的留言就是每次發生的時間、branch 與錯誤訊息。

### 本機遇到時：留一筆觀察就好

正在做別的事，`pnpm check:fast`（或 `pnpm check`）卻紅了一個看起來和改動無關的測試時，不要停下來修它，也不用找出原因。最多花幾分鐘看錯誤訊息，然後在再跑一次測試之前執行：

```bash
pnpm flaky:observe --note "只改了編輯器的游標，和匯入無關。像是第三個請求晚到。" "dropped again after Kushi closed halfway"
```

- `--note` 必填，一兩句就好：為什麼看起來無關，加上順手看到的線索（可能的原因、當時機器在忙什麼）。猜測就寫明是猜測。內容會公開，不要寫進真的筆記或個人資料。
- 後面的參數是測試名稱的一部分，可以給好幾個；不給就是上一次檢查失敗的每一個測試。改動弄壞的測試不要一起記，所以有好幾個失敗時要指名。
- 指令（`scripts/flaky/observe.ts`）先單獨重跑那個測試檔。又失敗就不記，它比較可能是真的壞了，回頭看是不是自己的改動造成的；通過才用測試全名找 `flaky` issue 留言。留言附上錯誤訊息、失敗的行號、branch、commit、改動的檔案、瀏覽器、耗時，以及失敗那次的 load average 與核心數，錯誤訊息裡的本機路徑會去掉。
- **沒有對應的 issue 就不記，也不要自己開一個。** 機器過載時一次會紅好幾個測試，每個都開 issue 只會把同一件事拆散。指令會印出沒記的測試，在回報裡寫出它的名稱和錯誤訊息就好；它真的不穩的話，CI 遇到時會開 issue。
- 單獨重跑通過不代表一定和改動無關，所以由 agent 判斷要不要執行，`pnpm check` 不會自己記。
- 本機觀察**不算 CI 紀錄**，也不會改 label 或重新打開已關閉的 issue：同一台忙碌的機器可能短時間內記下很多筆，也可能誤判。它是給之後修的人看的線索。
- 記完就回到原本的工作，在回報裡附上 issue 連結（有的話）。只有 `pnpm check` 和 `pnpm check:fast` 會留下失敗清單，直接跑 `vitest` 不會。

### 動手前：找出同一個原因的 issue

CI 一個測試開一個 issue，因為它判斷不了原因，所以同一個原因常常散在好幾個 issue。例如 PR #483 修好一種等法，就關掉了 14 個。接手修一個不穩的測試時，先看其他 open 的 `flaky` issue，`needs-triage` 的也要看，找出可能是同一個原因的：

- 同一個測試檔，或用到同一個 helper。
- 錯誤訊息或失敗的行號相同、相似。
- 在同一個 run，或同一次本機 `pnpm check` 裡一起失敗。

這些只是線索，不是證明。找到原因之後，才確認每個 issue 是不是真的同一個：能用同樣的方法重現、修好後不再失敗的，在同一個 PR 用 `Fixes` 一起關；只是換掉了同樣的寫法、沒有重現過的用 `Refs`，issue 保持開著，並在 PR 寫明。原因不同的分開處理。

### 先用 15 分鐘重現

接手修一個不穩的測試時，才照這一節與後面幾節做。

從開始處理 issue 就起算，用實際經過的時間，讀 CI log、跑測試的時間都算在內。這 15 分鐘的目標是在本機看到 issue 描述的那個症狀：同一個斷言、同一行、同樣的錯誤訊息，至少一次。途中冒出別的失敗不算重現，另外開一個 issue 記下來。

建議照這個順序試，越前面越便宜，不必每一步都做：

1. **讀 CI log 與失敗時的 trace。** Vitest 會印出失敗前每個 `userEvent` 步驟的開始時間與耗時，看它分辨是「很慢」還是「根本沒發生」。例如 #174 的三個步驟在 150ms 內就做完了，之後一整秒都沒有 redirect，所以問題不是負載讓步驟變慢。CI 會把失敗截圖上傳成 artifact（`failure-screenshots-chromium`、`failure-screenshots-firefox-<分片編號>`），也一起看。
2. **用同一個瀏覽器單獨跑那個檔。** Firefox 的跑法見上面的「Chromium 與 Firefox」。
3. **加 `--repeats`**，例如 `pnpm exec vitest run --project browser <檔案> --repeats 10`，每個測試跑完後再重複十次，一共跑十一次。Vitest 把重複算成同一個測試，所以輸出的測試數不會變成十倍；有一次失敗，那個測試就算失敗。
4. **加負載**，見下面的「在本機重現高負載」。
5. **照 CI 的方式跑整個 project**：別的測試檔留下的狀態，也可能是原因。

### 時間到了：讓下一次失敗留下證據

15 分鐘內重現不出來，就不再試了，也不用先問，直接做這兩件事：

- 開一個只加診斷、不修 bug 的小 PR，用 `Refs #N` 連到 issue（不寫 `Fixes`），issue 保持開著。診斷要永久留著：讓那個斷言失敗時，訊息就帶出分辨各個假設所需的狀態。例如把 `expect.poll(() => redirects.length).toBe(1)` 改成 poll 一個物件，裡面放 redirect 次數、表單上的值、錯誤訊息與送出過的請求，再用 `toEqual(expect.objectContaining({ redirects: 1 }))` 比對，失敗時的 diff 就會印出整個物件（`apps/web/src/app/testing.tsx` 的 `signInProgress`）。不要用 `toMatchObject`：它的 diff 會把沒比對的欄位藏起來。不要用之後要刪掉的暫時 log。
- 在 issue 上留言，列出已經排除的可能、各自的證據，以及還剩下哪些假設、每個假設在下次失敗時會留下什麼樣的證據。

### 兩輪診斷的上限

一輪診斷是一次「15 分鐘重現，重現不出來就加診斷、在 issue 留言」。同一個 issue 做了兩輪還沒找到原因，而且證據指向測試環境（瀏覽器、Playwright），不是產品程式碼，就不再追了，改用別的方式測同一個行為，例如用鍵盤送出表單，不用滑鼠點擊。在 issue 寫明繞開了什麼：原本的測法、改成什麼、哪些證據指向測試環境，日後才知道這個行為的測法換過，以及為什麼。

證據指向產品程式碼（例如 race condition）時不適用這個上限：那是要修的 bug，繼續查。

### 什麼時候修

每週排程從 2026-12-24 起停用。現在的做法是先讓 CI 蒐集紀錄，累積夠了，由維護者和 agent 一起看過 open 的 `flaky` issue，按原因分組，討論好要修哪幾組再動手。討論時先看最近 14 天 CI 紀錄最多的，以及有「重試後仍失敗」紀錄的（會讓 CI 變紅）。決定要修的，才由維護者或 agent 把 `needs-triage` 換成 `ready-for-agent`。

這個指令列出每個 open 的 `flaky` issue，紀錄多的在前面，依序是最近 14 天的 CI 紀錄筆數、其中重試後仍失敗的筆數、issue 編號與標題：

```bash
since=$(date -u -d '14 days ago' +%Y-%m-%dT%H:%M:%SZ)
gh api -X GET repos/yurenju/kushi/issues -f labels=flaky -f state=open -f per_page=100 \
  --jq '.[] | select(.pull_request | not) | "\(.number) \(.title)"' |
  while read -r n title; do
    kinds=$(gh api --paginate "repos/yurenju/kushi/issues/$n/comments?per_page=100&since=$since" \
      --jq ".[] | select(.created_at >= \"$since\") | .body | capture(\"^<!-- kushi-flaky-record: (?<kind>flaky|failed) -->\").kind")
    echo "$(grep -c . <<<"$kinds") $(grep -c failed <<<"$kinds") #$n $title"
  done | sort -k1,1nr
```

排程的 prompt 留在 [weekly-flaky.md](weekly-flaky.md)，要恢復時用。

### 在本機重現高負載

好幾個 agent 同時在一台機器上跑瀏覽器測試時（load average 4 到 10），只在負載下才出現的失敗會冒出來（#139）。懷疑一個測試在負載下不穩，或要確認修好了，就自己把負載拉高再跑：同時跑三份 `pnpm check`。不用另外安裝 `stress` 之類的工具，三份 `pnpm check` 的瀏覽器測試就是平常會遇到的那種負載。

三份要各自在不同的 worktree 跑，同一個 commit：同一個目錄裡的三份會共用 `routeTree.gen.ts`、`tsc -b` 的 build 資訊與 `.vitest/`，互相覆蓋。worktree 放在 repo 外，例如暫存目錄：

```bash
dir=$(mktemp -d)
for i in 1 2 3; do
  git worktree add --detach "$dir/load-$i" HEAD
  (cd "$dir/load-$i" && pnpm install --frozen-lockfile)
done
uptime
for i in 1 2 3; do
  (cd "$dir/load-$i" && pnpm check > "$dir/check-$i.log" 2>&1; echo "copy $i: exit $?") &
done
sleep 60; uptime
wait
```

- 還沒 commit 的改動不會進新的 worktree，先 commit（或用 WIP commit）再建。
- `pnpm install` 從 pnpm 的 store 連結，第二次之後很快；Playwright 的瀏覽器裝在使用者的快取目錄，三個 worktree 共用。
- 跑之前與跑到一半各記一次 `uptime`，結果連同 load average 一起寫進報告，才知道是在多高的負載下過的或紅的。一輪通過不代表穩定，連續跑三輪。
- 某一份紅了，先看是哪個測試、錯誤訊息是什麼，再用同一個 commit 單獨跑那個測試檔，分辨是負載才出現的問題還是真的壞了。
- 跑完用 `git worktree remove --force "$dir/load-$i"` 拆掉三個 worktree。

## 交給人之前先自己驗證

機器能確認的，自己先確認、先修好，再交給人。

- **外觀**：改了 UI 或樣式，就用 `pnpm dev` 跑起來（網址加上 `?fake-vault=empty`、`ready`、`needs-permission` 或 `unsupported`，就用記憶體裡的範例筆記庫打開 app，不用點真的目錄選擇器；只在 `pnpm dev` 有效；`ready` 時這個記憶體筆記庫也是 `globalThis.kushiDevVault`，可以在 Playwright 的 `page.evaluate` 裡用 `writeOutside`、`failWrites` 做出衝突和存檔失敗），用 Playwright 截圖，自己打開截圖看，對照 `docs/design-system.md`，有不對的先修，修完再截一次。淺色和深色都截（Playwright 的 `colorScheme`），也截出相關的狀態，例如游標停在某處、選取範圍、hover。要確認某個樣式有沒有生效，就截開和關兩個版本，再用 `getBoundingClientRect` 量出差距。最後把截圖附在 PR 裡（見下面的「PR 附截圖」），附上你看過、修過什麼。
- **手機**：用 Playwright 的 `newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })` 開頁面，用 `tap()` 點，淺色和深色都截；再用 320px 寬看一次，確認沒有橫向捲動（`document.documentElement.scrollWidth` 等於 `innerWidth`）。改到觸控尺寸時也看平板（1024×768）。和 Safari 有關的行為可以用 Playwright 的 WebKit（`pnpm exec playwright install webkit`）先跑一次同樣的 script；它不是 iPhone，不能代替真機。
- **操作**：點擊、按鍵、選取、剪貼簿、組字這類行為，用 Playwright 在真的頁面上操作一次，檢查結果。會重複用到的確認寫成瀏覽器測試；一次性的確認，script 放在 repo 外的暫存目錄。編輯器的行為用下面的 `kushiDevEditor` 讀結果，截圖只留給外觀。
- **手感**才需要人親自試：打字的節奏和延遲感、真實輸入法的表現（候選視窗的位置與閃動、各平台的事件順序）、讀起來舒不舒服。報告或 PR 裡「需要人親自試」的項目只列這些。
- repo 外的 script 解析不到 `playwright` 這個套件名稱，要用絕對路徑載入 repo 裡的：`import { chromium } from "<repo>/node_modules/playwright/index.mjs"`。

### PR 附截圖

改了 UI 或樣式、畫面看起來會不一樣的 PR，一定要附截圖（screenshot）。只改行為、外觀沒變的，用測試結果當證據，不附截圖。

- **附哪些**：改完後的淺色與深色各一張（改到手機版面時，用 390px 寬的），加上相關的狀態（hover、選取範圍等）。修改既有外觀時，再附改之前的截圖對照；新功能不用。
- **只用範例筆記庫**：repo 是公開的，上傳的截圖誰都看得到。只用 `?fake-vault=…` 的記憶體筆記庫截圖，畫面裡不能出現本機真的筆記。
- **檔案放 repo 外**：截圖存在 repo 外的暫存目錄，不 commit。
- **怎麼附**：用 gh 的 `--attach`（需要支援它的 gh，2.108.0 可以）。PR 內文寫在檔案裡，在 Evidence 段用相對於內文檔案的路徑引用截圖，gh 上傳後會把路徑換成上傳後的網址：

  ```markdown
  ## Evidence

  ![淺色：側欄展開](./light.png)
  ![深色：側欄展開](./dark.png)
  ```

  ```bash
  gh pr create --title "…" --body-file "$tmp/body.md" --attach "$tmp/light.png" --attach "$tmp/dark.png"
  ```

  內文沒有引用的附件會接在內文最後，所以每張都在 Evidence 段裡引用。

- **上傳失敗或之後補**：部分附件上傳失敗時，PR 仍會建立、指令以非 0 結束。用 `gh pr edit <PR> --attach …` 補上；PR 開了之後才截的圖也這樣補。

### 用 `kushiDevEditor` 驗證編輯器

`pnpm dev` 下，目前打開那則筆記的編輯器是 `globalThis.kushiDevEditor`，不用從 DOM 找編輯器。並排好幾格時，是正在用的窗格裡的那個，換到另一格就跟著換；同一篇筆記開在兩格時也是各有一個。換一則筆記時它換成新的編輯器，離開筆記畫面（回到「從左邊選一篇筆記。」）時移除。Canvas 上正在編輯文字卡片時，它是那張卡片的編輯器，每次輸入後的檢查也一樣會跑；`kushiDevCanvas.check()` 也會檢查它。有沒有 `?fake-vault` 都有，正式版沒有。它在 app 載入後另外載入（`import.meta.env.DEV` 下的動態 import），所以頁面剛打開時要先等它出現（下面例子裡的 `waitForFunction`）；在它載入前的輸入也不會跑增量檢查。它就是那個 `EditorView`（`text()`、`state()`、`composing()`、`settled()` 等），再加上兩個函式：

- `snapshot()`：`snapshotOf` 讀出的 snapshot，可以直接從 `page.evaluate` 傳回來。
- `check()`：整篇的一致性檢查（`checkConsistency`），一致時是 `[]`。

用法是：用 Playwright 送真實輸入（鍵盤、滑鼠，組字用 CDP 的 `Input.imeSetComposition` 與 `Input.insertText`），每一步 `await settled()`，再讀 snapshot 或跑檢查。不要透過 `kushiDevEditor` 改編輯器（例如 `select`、`replace`），那會跳過輸入層（ADR 0010）。

```js
const page = await browser.newPage();
await page.goto(
  `http://localhost:5173/n/${encodeURIComponent("日記/2026-12-10.md")}?fake-vault=ready`,
);
await page.waitForFunction(() => globalThis.kushiDevEditor !== undefined);

await page.locator(".kushi-line", { hasText: "今天把側欄做出來了。" }).click();
await page.keyboard.press("End");
await page.keyboard.press("Enter");
await page.keyboard.type("- 買 **咖啡豆**");

await page.evaluate(() => globalThis.kushiDevEditor.settled());
const snapshot = await page.evaluate(() => globalThis.kushiDevEditor.snapshot());
const mismatches = await page.evaluate(() => globalThis.kushiDevEditor.check());
```

這段跑完，`snapshot.selection` 是 `{ anchor: { line: 3, column: 11 }, focus: { line: 3, column: 11 } }`，`snapshot.lines[3]` 是：

```json
{
  "text": "- 買 **咖啡豆**",
  "kind": { "kind": "list-item", "level": 1 },
  "showsSource": false,
  "spans": [
    { "from": 0, "to": 1, "role": "line-mark", "styles": [] },
    { "from": 1, "to": 2, "role": "hanging-space", "styles": [] },
    { "from": 2, "to": 4, "role": "text", "styles": [] },
    { "from": 4, "to": 6, "role": "inline-mark", "styles": ["strong"] },
    { "from": 6, "to": 9, "role": "text", "styles": ["strong"] },
    { "from": 9, "to": 11, "role": "inline-mark", "styles": ["strong"] }
  ]
}
```

（這裡只列出幾個欄位，snapshot 的每一行還有連結與行內符號各自是否展開、嵌入等。）`mismatches` 是 `[]`。不是空的時，每一筆有行號（選取範圍那一筆沒有）、項目、預期值與實際值，就是畫面與模型不一致的地方，先修好再交給人。組字時，`imeSetComposition` 之後 `snapshot().composing` 是 `true`，`insertText` 結束組字後再 `settled()`，snapshot 就是對齊回模型的結果。

`pnpm dev` 下另外還有增量檢查（incremental check）：app 給編輯器 `checkAfterInput` 選項（`snapshot.ts` 的 `logMismatches`），每次輸入處理完，就對改到的行、選取範圍與顯示原文的行跑一致性檢查，不一致時用 `console.error` 印出 `formatMismatches` 的訊息，編輯器照常運作。所以用 Playwright 操作時，順手收集 console 的 error（`page.on("console", …)`），有這則訊息就是畫面與模型不一致。它只看改到的行，沒改到的行壞了要靠 `check()` 才看得到。正式版不傳這個選項，也不 import 檢查模組；`scripts/verify-dist.ts` 會檢查正式版的 JavaScript 裡沒有這些程式。瀏覽器測試要打開它時，傳給 `mountForTest(text, { checkAfterInput: logMismatches })`。

### 用 `kushiDevCanvas` 驗證 Canvas

`pnpm dev` 下，正在用的窗格裡的 Canvas 是 `globalThis.kushiDevCanvas`，載入和移除的時機同 `kushiDevEditor`，正式版沒有。好幾個 Canvas 並排時，按到另一個就換成那個；瀏覽器測試要看不是正在用的那個，用 `canvas/snapshot.ts` 的 `inPane(窗格的元素, canvasSnapshot)`。它只能讀，沒有會改變 Canvas 的函式；操作一律用真的滑鼠、手指和鍵盤（ADR 0022）。

- `snapshot()`：畫面上有什麼，從 DOM 讀：位置與比例、是否穩定、進行中的手勢，目前是哪一層（`detail`：`content`、`names` 或 `blocks`），看得到的卡片（`rect` 是視窗座標，還有是否選取、內容的狀態 `content`：`unread` 還沒要讀、`loading` 正在讀或畫、`shown`、`offline`、`missing`、`failed`，只顯示名稱時是 `named`）、群組、連線、群組名稱。縮到只剩色塊時，卡片在 `blocks`（位置和顏色從畫出來的形狀讀回來，不是抄模型，由它們認出是哪一張；種類和名稱是那張卡片的，`selected` 看外框），`cards` 只剩選取的和有焦點的；`nameTip` 是色塊旁邊顯示的名稱。編輯的狀態：`selected`（選取的 id，不在畫面上的也算）、`drag`（進行中的拖曳：`kind` 是 `moving`、`resizing`、`selecting`、`adding`、`connecting` 或 `reconnecting`，拖的 `ids`，預覽的 `rects` 和框選的 `area` 是 Canvas 座標，`target` 會放在哪個東西上，`accepted` 現在放開算不算數；拉連線或改接時 `line` 是畫出來的那條線，`path` 是它的路徑，`joins` 是會接上的 `node` 和 `side`）、`dots`（看得到的圓點和連線兩端：`of` 是哪個東西的，`which` 是 `top`、`right`、`bottom`、`left` 或 `from`、`to`，`at` 是視窗座標，從那裡拖）、`toolbar`（按鈕、位置，和 `colors`、`arrows` 的選項與選了哪個）、`menu`（右鍵選單的項目）、`menuChoices`（選單裡的顏色和箭頭）、`labelling`（正在寫的連線文字或群組名稱：`id`、框裡的 `text`，組字中的也算）、`allowed`（`all`、超過上限時的 `less`、只能看的 `none`）、`canUndo`、`canRedo`、`unsaved`（還有修改沒寫進檔案），以及 `writing`（正在編輯的文字卡片：`card` 是 id，`isNew` 是新增的、沒寫東西就不留下，`editor` 是它的編輯器的 snapshot，同 `kushiDevEditor.snapshot()`）。`find` 是找卡片：`open`、框裡的字 `query`、清單 `found`（由上到下，每項有卡片或群組的 `id`、`name`、寫在哪裡的 `where`）、Enter 會前往的 `current`（id，清單空的時候沒有），和清單下面那句話 `says`。`extending` 是把連線放在空白處、還在問要接到什麼的時候（選單，或之後選筆記的面板）：`adds` 是框照哪一種卡片（`text` 或 `file`），`line` 是畫出來的線的路徑，`place` 是虛線框在 Canvas 上的矩形。可以直接從 `page.evaluate` 傳回來。
- `check()`：畫面和模型的一致性檢查，一致時是 `[]`。連線比對畫面附近該有哪些、怎麼走、箭頭、文字、顏色和是否選取；圓點、拉到一半的線和正在寫的框也比對。找卡片開著時也檢查清單每一項的名稱和位置，以及選到的是哪一項。
- `settled()`：動畫和重畫都做完時 resolve，不等檔案讀完。
- `loaded(...ids)`：這些卡片在目前這一層該顯示的都顯示了（內嵌的圖片也算），或確定顯示不了時 resolve。筆記要等 Canvas 停下來才讀，由 app 的時鐘決定：瀏覽器測試用 `createManualClock` 時，移動之後要 `clock.advance(1000)` 才會讀。卡片不在畫面附近就沒有元素，會一直等。
- `toClient({ x, y })`：Canvas 座標換成視窗座標，拿來給滑鼠用。
- `rectOf(id)`：一張卡片或一個群組在視窗裡的矩形，不在畫面上也算得出來。

`?fake-vault=ready` 的 `專案/Kushi/旅行計畫.canvas` 用到 JSON Canvas 1.0 的所有欄位，`白板.canvas` 是空的。`大白板/大白板.canvas` 是用固定種子產生的大型 Canvas（1,218 張筆記卡片、16 個群組（最大的一個有 175 張卡片）、210 條連線，約 47,000 × 43,000，檔案超過 226 KB），用來看縮放的三層和順不順。它和它的筆記由 `packages/core/src/core/canvas/big-canvas.ts` 的 `bigCanvas()` 產生，只有 `?fake-vault=ready` 和要它的測試才有，一般測試用的 `createSampleVault()` 沒有。

```js
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(
  `http://localhost:5173/n/${encodeURIComponent("專案/Kushi/旅行計畫.canvas")}?fake-vault=ready`,
);
await page.waitForFunction(() => globalThis.kushiDevCanvas !== undefined);
await page.evaluate(() => globalThis.kushiDevCanvas.settled());

// 點一張卡片來選取它。
const note = await page.evaluate(() => globalThis.kushiDevCanvas.rectOf("note"));
await page.mouse.click(note.x + note.width / 2, note.y + note.height / 2);

// 按住 Canvas 座標 (-100, 330) 的空白處，往右下拖。
const from = await page.evaluate(() => globalThis.kushiDevCanvas.toClient({ x: -100, y: 330 }));
await page.mouse.move(from.x, from.y);
await page.mouse.down();
await page.mouse.move(from.x + 90, from.y + 60, { steps: 5 });
const dragging = await page.evaluate(() => globalThis.kushiDevCanvas.snapshot().gesture);
await page.mouse.up();

// 放大，等動畫結束。
await page.getByRole("button", { name: "放大" }).click();
await page.evaluate(() => globalThis.kushiDevCanvas.settled());
const snapshot = await page.evaluate(() => globalThis.kushiDevCanvas.snapshot());
const mismatches = await page.evaluate(() => globalThis.kushiDevCanvas.check());
```

這段跑完，`dragging` 是 `"panning"`，`mismatches` 是 `[]`，`snapshot.view.zoom` 約 0.88（一開始約 0.70，放大一次乘 1.25），點過的那張卡片是：

```json
{
  "id": "note",
  "kind": "file",
  "name": "在咖啡店寫字的一年",
  "rect": { "x": 687.8, "y": 134.9, "width": 228.6, "height": 175.9 },
  "selected": true,
  "content": "shown"
}
```

（`rect` 的數字只留一位小數。）`content` 是 `named`（縮小了，只有名稱或色塊）、`unread`（還沒讀到）、`loading`（讀到了，還沒畫）、`shown`、`offline`、`missing` 或 `failed`。

瀏覽器測試用同一組函式，在 `apps/web/src/app/canvas/snapshot.ts`（`canvasSnapshot`、`settled`、`cardsLoaded`、`checkCanvas`、`toClient`、`rectInClient`）：操作用 `mouse`、手指用 `testing.tsx` 的 `touchDrag`、`touchPinch`、`touchTap`，斷言寫在快照上。拖曳用 `mouse.drag`（見下面）。一致性檢查不用自己呼叫：`unmountApps` 卸下畫面前會先檢查，不一致時那個測試失敗。手勢的規則先在 `packages/core/src/core/canvas/gestures.test.ts` 用事件序列測，瀏覽器測試只確認事件轉得對、畫面畫得對。

**拖曳用真實滑鼠，不要 `dispatchEvent`。** 自己送的事件沒有指標捕捉、`pointercancel` 和瀏覽器的拖放，漏掉的正是會出錯的地方。用 `editor/view/testing.ts` 的 `mouse.drag(from, to, { via, steps, before, modifiers })`：在 `from` 按下，經過 `via` 到 `to`，每一段送 `steps` 次移動，執行 `before`，再放開。`modifiers` 從按下之前一直按到放開之後，和人的手一樣，所以 `before` 裡的按鍵也帶著它們：框選時按 Esc 其實是 Shift+Esc。位置從畫面拿（`rectInClient`、`toClient`），不要寫死像素。從側欄拖檔案到 Canvas 也一樣，起點是那一列（`[data-note-path]` 或 `[data-entry-path]`）的位置；`snapshot().drag.adds` 是拖的檔案和預覽在視窗裡的矩形。`before` 用來看拖到一半的樣子，或按 Esc 取消：

```ts
await mouse.drag(middleOf("甲"), middleOf("乙"), {
  before: () => expect(canvasSnapshot().drag).toMatchObject({ kind: "moving", ids: ["甲"] }),
});
await mouse.drag(corner, blank, { modifiers: ["Shift"] }); // 框選
```

放開時離按下的位置 4px 以內是點一下，所以「拖出去再拖回來」也不算拖曳。例外是 `canvas.perf.test.ts`：它量每次移動要多久，移動事件是程式送的，只看時間，不拿來確認行為。

## 版本比較（`pnpm perf:compare`）

改到編輯器輸入、算繪、選取的熱路徑（hot path）時，push 前在自己的機器上跑一次 `pnpm test:perf` 與 `pnpm perf:compare`：前者確認每個情境仍在 50ms 上限內，後者確認沒有比錨點版本（anchor）慢。兩個指令分開跑，因為一個是絕對上限、一個是相對錨點，失敗時的處理不同。CI 跑的是同樣兩個指令。

- **它做什麼**：把量測頁面（`apps/web/src/app/measurement/`，只放編輯器）分別從錨點 commit 與目前的工作目錄 build 出來，在同一個 headless Chromium 的兩個分頁裡，交錯量測核心情境（開頭打字、中間打字、組字結束、換行、貼上、`[[` 後打字），每個情境比較兩邊的中位數。任一情境超過錨點的 1.2 倍就失敗。兩邊在同一台機器、同一段時間量，機器快慢在比值裡抵消，所以任何機器都適用。本機約 20 秒，錨點的 build 會快取在 `node_modules/.cache/perf-compare/`。
- **CI**：`.github/workflows/perf-compare.yml` 的 `perf-compare` job 在 PR 上先跑 `pnpm test:perf`，再跑 `pnpm perf:compare`，跟 `check` 平行。它只在 PR 改到編輯器或 Canvas 時跑：`apps/web/src/editor/`、它往下依賴的 `packages/core/src/`、量測頁面與 `apps/web/src/app/styles/`、`scripts/perf/`（含錨點檔）、`apps/web/vite.measurement.config.ts`、各套件的 `package.json`、`pnpm-lock.yaml`，以及這個 workflow 本身。其他 PR 不會跑它。
- **錨點**：`scripts/perf/anchor.txt` 裡的 commit hash。量測的是工作目錄，所以還沒 commit 的改動也算在內。
- **失敗時**：失敗訊息列出每個情境兩邊的數字。先找出改動讓每次輸入多做了什麼，修好再跑。如果這個成本是刻意的（例如新功能本來就要多做事），就移動錨點。

### 移動錨點

移動錨點就是在 PR 裡把 `scripts/perf/anchor.txt` 的 hash 改成這個 PR 分支上的 commit，並在 PR 描述寫明為何接受這次的成本。擁有者審核 PR 時核准。

量測頁面的介面（`window.kushiMeasurement` 的 `mount(text, files)`、`placeCaret(line, column)`）要保持小而穩定：版本比較用同一套程式驅動錨點與目前的版本，介面的形狀一改，舊錨點就跑不了。真的要改時，同一個 PR 也要移動錨點，並說明理由。

錨點的頁面是用目前 checkout 的 `node_modules` build 的；依賴升級讓舊錨點 build 不起來時，也是移動錨點。

## E2E

M1 的功能齊全之前不寫 E2E 測試。
