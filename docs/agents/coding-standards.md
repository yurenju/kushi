# 程式碼準則

能用工具檢查的規則都交給 `pnpm check`，它的錯誤訊息會說明怎麼修。這份文件只寫工具檢查不了的判斷，以及規則背後的理由。

## 工具鏈

- **TypeScript 7**（原生編譯器）負責型別檢查。嚴格度開到最高：`strict`，加上 `noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noImplicitOverride`、`noPropertyAccessFromIndexSignature`。
- **Oxlint** 以 `--type-aware` 模式做 lint。typescript-eslint 不支援 TS 7，所以不用 ESLint。專案自己的規則寫成 Oxlint 的 JS plugin。
- **oxfmt** 負責格式化（設定在 `.oxfmtrc.json`），Claude Code 的 hook 在每次編輯後自動跑；手動跑用 `pnpm format`。
- 套件管理用 **pnpm**，整個 repo 是單一 package。

## 型別

- 型別由值推導或在邊界宣告，讓編譯器證明正確。`any`、`as` 斷言、非空斷言 `!` 由 lint 擋下。
- 真的需要斷言時（例如 DOM API 的型別太寬），在上一行加上 lint 例外註解，並在 `--` 後面寫明為什麼這裡安全：
  `// oxlint-disable-next-line typescript/consistent-type-assertions -- <為什麼安全>`。
  用不到的例外註解本身也會被 lint 擋下。`as const` 不算斷言，可以直接用。
- 外部資料（檔案內容、frontmatter、網路回應）在進入程式的那一刻就解析成明確的型別，解析失敗就是預期錯誤，見 [errors.md](errors.md)。

## 模組分層

`src/` 依下面的順序分層，每一層只 import 自己和上面幾層：

1. `lib/`：通用工具，例如 Result library
2. `core/`：筆記庫、索引等領域邏輯，不碰 DOM
3. `editor/core/`：編輯器的純核心，不碰 DOM
4. `editor/view/`：編輯器的 DOM 層
5. `adapters/`：檔案系統、wspc drive 等外部儲存
6. `app/`：React 寫的 UI 外殼

型別檢查分成三個 tsconfig，由 `tsconfig.json` 以 project references 串起來：`tsconfig.nodom.json`（`lib/`、`core/`、`editor/core/`）、`tsconfig.dom.json`（`editor/view/`、`adapters/`、`app/` 與 `src/main.tsx`）、`tsconfig.tools.json`（設定檔、`scripts/`、`lint/`）。`tsconfig.nodom.json` 不含 DOM 型別，在這幾層用到 `document` 或 `window` 會直接編譯失敗。反向的 import 由 lint（`kushi/layer-imports`）擋下；從無 DOM 的層 import 有 DOM 的層，`tsc` 也會報 TS6307。兩層都需要的型別，放到比較上面（編號較小）的那一層。

轉接器（Adapter）是一個方法都回傳 `AsyncResult` 的 interface，透過參數或建構子傳入。測試時傳入記憶體版本，不使用 DI 框架。

## 瀏覽器支援

- 預設可以使用 Baseline Newly available（新近可用）的功能，不寫 polyfill，也不寫 fallback。
- Chromium 限定的 API，例如 File System Access、EditContext，只能用在本機模式（local mode）。
- M1 只支援電腦上的 Chromium。M2 會上手機（包括 iOS Safari），但手機只走遠端模式（remote mode），所以遠端模式的程式碼不能依賴 Chromium 限定的 API。
- 寫 HTML、CSS 或使用瀏覽器 API 之前，先查 `modern-web-guidance` skill，確認寫法是否現代、是否在 Baseline 範圍內。

## 語言

- 識別字、程式碼註解、commit message 都用英文。
- PR 的標題和說明用繁體中文，識別字、指令、檔名照原樣保留。
- `GLOSSARY.md`、ADR、`docs/` 底下的文件用繁體中文。
- 領域概念的命名照 `GLOSSARY.md`。每個詞條都附有英文名稱，程式碼就用那個英文名稱。
