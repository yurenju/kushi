# 測試

新功能和修 bug 都先寫一個會失敗的測試，看它變紅，再寫實作讓它變綠（TDD）。修 bug 時，那個紅燈的測試就是 bug 存在的證據，也是之後的回歸測試。

測試框架是 Vitest，設定在 `vite.config.ts`。測試檔放在被測的檔案旁邊，命名為 `*.test.ts`（或 `*.test.tsx`），跑哪一種環境由所在的目錄決定，不用另外標註。型別層面的保證（例如漏處理一個 `_tag` 要編譯失敗）用 `// @ts-expect-error` 寫進測試，由 `pnpm check` 的型別檢查驗證。

測試依它要碰到什麼，分成兩種環境：

## Node（不碰 DOM）

適用於 `lib/`、`core/`、`editor/core/`，以及 `scripts/`、`lint/` 裡的工具。

- 需要讀寫檔案的地方，傳入記憶體版本的轉接器，不碰真實的檔案系統。
- 有「對任何輸入都成立」的性質時，用 fast-check 寫 property test，而不是只挑幾個例子。編輯器純核心至少要有這幾條：
  - 任何檔案讀進來再存回去，每個 byte 都一樣，包括任意 Unicode、CRLF、行尾空白、沒有結尾換行。
  - 任何一次編輯，只有被碰到的那幾列會改變。
- 手感規則盡量寫在這一層驗證。它跑得快，也測得徹底。

## 瀏覽器（Vitest browser mode + Playwright Chromium）

適用於 `editor/view/`、`adapters/`、`app/` 和需要真實 DOM 的元件，用來驗證輸入事件和渲染。jsdom 模擬不出輸入法組字、選取範圍和版面，所以這一層不用 jsdom。

用到路由的畫面，測試時用 `createAppRouter(createMemoryHistory({ initialEntries: [路徑] }))` 建一個新的 router 來 render，不碰真的 `window.location`，每個測試也不共用同一個 router。寫法見 `src/app/router.test.tsx`。

中文輸入法的測試方法另外寫在 [editor-input.md](editor-input.md)。

## 交給人之前先自己驗證

機器能確認的，自己先確認、先修好，再交給人。

- **外觀**：改了 UI 或樣式，就用 `pnpm dev` 跑起來，用 Playwright 截圖，自己打開截圖看，對照 `docs/design-system.md`，有不對的先修，修完再截一次。淺色和深色都截（Playwright 的 `colorScheme`），也截出相關的狀態，例如游標停在某處、選取範圍、hover。要確認某個樣式有沒有生效，就截開和關兩個版本，再用 `getBoundingClientRect` 量出差距。最後把截圖交給人看（傳給使用者，或附在 PR 裡），附上你看過、修過什麼。
- **操作**：點擊、按鍵、選取、剪貼簿、組字這類行為，用 Playwright 在真的頁面上操作一次，檢查結果。會重複用到的確認寫成瀏覽器測試；一次性的確認，script 放在 repo 外的暫存目錄。
- **手感**才需要人親自試：打字的節奏和延遲感、真實輸入法的表現（候選視窗的位置與閃動、各平台的事件順序）、讀起來舒不舒服。報告或 PR 裡「需要人親自試」的項目只列這些。
- repo 外的 script 解析不到 `playwright` 這個套件名稱，要用絕對路徑載入 repo 裡的：`import { chromium } from "<repo>/node_modules/playwright/index.mjs"`。

## E2E

M1 的功能齊全之前不寫 E2E 測試。
