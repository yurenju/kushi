# 程式碼準則

能用工具檢查的規則都交給 `pnpm check`，它的錯誤訊息會說明怎麼修。這份文件只寫工具檢查不了的判斷，以及規則背後的理由。

## 工具鏈

- **TypeScript 7**（原生編譯器）負責型別檢查。嚴格度開到最高：`strict`，加上 `noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noImplicitOverride`、`noPropertyAccessFromIndexSignature`。
- **Oxlint** 以 `--type-aware` 模式做 lint。typescript-eslint 不支援 TS 7，所以不用 ESLint。專案自己的規則寫成 Oxlint 的 JS plugin。
- **oxfmt** 負責格式化（設定在 `.oxfmtrc.json`），Claude Code 的 hook 在每次編輯後自動跑；手動跑用 `pnpm format`。
- 套件管理用 **pnpm**，整個 repo 是一個 pnpm workspace，見下面的「套件」。

## 型別

- 型別由值推導或在邊界宣告，讓編譯器證明正確。`any`、`as` 斷言、非空斷言 `!` 由 lint 擋下。
- 真的需要斷言時（例如 DOM API 的型別太寬），在上一行加上 lint 例外註解，並在 `--` 後面寫明為什麼這裡安全：
  `// oxlint-disable-next-line typescript/consistent-type-assertions -- <為什麼安全>`。
  用不到的例外註解本身也會被 lint 擋下。`as const` 不算斷言，可以直接用。
- 外部資料（檔案內容、frontmatter、網路回應）在進入程式的那一刻就解析成明確的型別，解析失敗就是預期錯誤，見 [errors.md](errors.md)。

## 套件

repo 是 pnpm workspace（`pnpm-workspace.yaml`）：部署的東西放在 `apps/`，共用的程式碼放在 `packages/`。

- `packages/core`（`@kushi/core`）：`lib/`、`core/`、`editor/core/`、`sync/`、`workflows/`，都不碰 DOM；介面文字的翻譯也放這裡（`src/translations/`）。
- `apps/web`（`@kushi/web`）：Kushi app，也就是 `lib/`、`editor/view/`、`adapters/`、`app/`、`src/main.tsx`、靜態檔（`public/`、`index.html`）與 Vite 設定。
- `apps/server`（`@kushi/server`）：伺服器（Worker 與 Durable Object）。

套件之間的依賴方向由各自的 `package.json` 決定。`@kushi/server` 的依賴裡沒有 React，也沒有 `editor/view`（在 `@kushi/web` 裡）。它也不能 import `@kushi/core` 的 `workflows/`，由同一條 lint（`kushi/package-imports`）擋下，所以只改 `workflows/` 時 `pnpm check:fast` 不跑伺服器的測試。各套件的 `src/` 只能 import 自己 `package.json` 列出的套件（加上根目錄 `package.json` 給所有套件測試用的工具，例如 Vitest、fast-check），也不能用相對路徑伸進別的套件，這兩件事由 lint（`kushi/package-imports`）擋下。要用別的套件的程式碼，先把它加進 `dependencies`（內部套件寫 `"workspace:*"`），再用套件名稱 import，例如 `@kushi/core/lib/result/index.ts`。內部套件的 `exports` 直接指向 TypeScript 原始碼，不需要 build。

根目錄只放整個 repo 共用的東西：`pnpm check` 與其他 `scripts/`、`lint/`、TypeScript 與 Oxlint 的設定，以及跑所有套件測試的 `vitest.config.ts`。

## 模組分層

每個套件的 `src/` 依下面的順序分層，每一層只 import 自己和上面幾層：

1. `lib/`：通用工具，例如 Result library（`@kushi/core`）；`@kushi/web` 也有一個，放要用 React 或 DOM 的，例如寫介面文字的 `t`
2. `core/`：筆記庫、索引等領域邏輯，不碰 DOM（`@kushi/core`）
3. `editor/core/`：編輯器的純核心，不碰 DOM（`@kushi/core`）
4. `sync/`：同步協定與同步核心，不碰 DOM（`@kushi/core`）
5. `workflows/`：app 的流程，不碰 DOM（`@kushi/core`）。現在有存檔與衝突、Canvas（`canvas/`）、發布（`publishing/`）、任務（`tasks/`：任務庫的存檔與同步、連結目錄、完成或刪除時底下的子任務怎麼辦）
6. `editor/view/`：編輯器的 DOM 層（`@kushi/web`）
7. `adapters/`：檔案系統、wspc drive 等外部儲存（`@kushi/web`）
8. `app/`：React 寫的 UI 外殼（`@kushi/web`）

`workflows/` 不寫介面文字，也不用瀏覽器的功能：

- **發生什麼事**用傳進來的 `tell` 回報，內容是以 `_tag` 分辨的 union，例如 `workflows/saving-news.ts` 的 `SavingNews`；使用者可以選的做法（再試一次、存回原處）是裡面的函式。`app/` 用 `match` 選要顯示哪一則訊息。
- **瀏覽器的功能**（例如動畫的 `Frames`）和寫進筆記庫的字（`copyMark`）由 `app/` 傳進來。
- React 的 context 和 hook 留在 `app/`。

型別檢查每個套件一個 tsconfig，由根目錄的 `tsconfig.json` 以 project references 串起來：`packages/core/tsconfig.json`、`apps/web/tsconfig.app.json`（app 的原始碼）與 `apps/web/tsconfig.node.json`（app 的 Vite 設定）、`apps/server/tsconfig.json`，以及 `tsconfig.tools.json`（根目錄的設定檔、`scripts/`、`lint/`）。只有 `apps/web/tsconfig.app.json` 含 DOM 型別，其他套件用到 `document` 或 `window` 會直接編譯失敗。同一個套件裡反向的 import 由 lint（`kushi/layer-imports`）擋下。兩層都需要的型別，放到比較上面（編號較小）的那一層。

轉接器（Adapter）是一個方法都回傳 `AsyncResult` 的 interface，透過參數或建構子傳入。測試時傳入記憶體版本，不使用 DI 框架。

## 介面文字

介面上看得到、聽得到的字（包括 `aria-label`、`title`、`placeholder`、通知和錯誤說明）以英文為原文，再翻成每一種**介面語言**。決定的理由見 [ADR 0024](../adr/0024-interface-text-is-written-in-english-and-translated-in-a-file-per-language.md)，語氣見[設計系統的「文字與語氣」](../design-system.md#文字與語氣)。

### 加一句話

1. 寫在用到它的程式旁邊的 `<區域>.messages.ts`。一個檔案只有一個 `defineMessages`，第一個參數是區域名稱，和檔名相同；同一個 app 裡區域名稱不重複。這種檔案只 import `defineMessages`。

   ```ts
   import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

   export const trashMessages = defineMessages("trash", {
     empty: { about: "Button above the list: asks, then deletes for good", en: "Empty trash…" },
     deleted: {
       about: "Notice once it is done. {count} is how many notes",
       en: { one: "Deleted {count} note.", other: "Deleted {count} notes." },
     },
     help: {
       about: "Under the list. <link> opens the help page; {vault} is the vault’s name",
       en: "Notes from “{vault}” stay for 30 days. <link>Read more</link>",
     },
   });
   ```

2. 在顯示的地方用 `apps/web/src/lib/i18n/index.ts` 的 `t` 寫出來。少給、多給變數，型別檢查都不會過。

   ```tsx
   t(trashMessages.empty);
   t(trashMessages.deleted, { count });
   rich(trashMessages.help, { vault: name, link: (text) => <a href="/help">{text}</a> });
   ```

3. 每一種語言都在 `packages/core/src/translations/<語言>/web/<區域>.json`（伺服器的在 `server/`）加上翻譯。先讀那個語言的 `guide.md`，再看 `about` 和它用在哪裡。`from` 是譯自的英文，照抄；`text` 是翻譯。

   ```json
   {
     "deleted": {
       "from": { "one": "Deleted {count} note.", "other": "Deleted {count} notes." },
       "text": { "other": "已刪除 {count} 篇筆記。" }
     }
   }
   ```

4. 跑 `pnpm check:static`。沒有翻譯、英文改了、變數或標籤對不上、少了單複數的形式、`about` 是空的，都會說是哪一句、怎麼修。英文改了的時候要重看每個翻譯是不是還對，不是只把 `from` 換掉。

### 規則

- **`about` 給翻譯的人看**，用英文寫：它在畫面的哪裡、是什麼（按鈕、標題、通知）、什麼時候出現；按鈕說按了會怎樣；每個 `{變數}` 和 `<標籤>` 是什麼。光看英文會有兩種意思的地方要說清楚（open 是動詞還是狀態）。正式版裡沒有 `about`。
- **一句話就是一則訊息，不要拼。** 不用 `+`、樣板字串或 `join` 把片段接成句子，也不把翻好的詞塞進另一句（檔名、筆記庫名稱、數字這類資料可以）：語序和詞形每種語言都不同。例外是用標點隔開並排的內容（「日期：今天」），它不隨前後文改變詞形。差一個詞的兩句（「刪除筆記」「刪除目錄」）寫成兩則訊息。句子中間有連結或粗體時用標籤和 `rich`，不要拆成三段。
- **跟著數量變的句子**用 `{ one, other }`，數量的變數叫 `count`，每種語言各自有幾種形式由 `Intl.PluralRules` 決定。0 有特別的說法時，另外寫一則，由程式選。
- **數字、日期、列舉、排序**用 `t.number`、`t.date`、`t.list`、`t.collator`，不自己組，也不用沒給語言的 `toLocaleString`。當變數傳進去的數字會照語言寫（`1,234`）；編號、年份這類不要分隔的，先轉成字串。
- **模組載入時不要呼叫 `t`**，那時還不知道是什麼語言，會 panic。常數和 prop 放訊息本身（型別是 `Message`），顯示時才 `t(message)`。
- **下層不決定字。** `@kushi/core` 和 `adapters/` 回傳是什麼情況（預期錯誤的 `_tag`、狀態），由 `app/` 選哪一則訊息。
- 好幾個地方意思完全一樣的（取消、關閉、再試一次）用 `common.messages.ts`；只是剛好同一個英文字的，各自寫。
- 使用者寫的東西、已經有的檔名、路徑、程式碼不翻譯。
- **程式碼的字串不寫中文或日文**，包括樣板字串、JSX 的文字和 `index.html`，全形標點也算；lint（`kushi/no-untranslated-text`）會擋下。註解和正規表示式不檢查。不檢查的檔案列在 `.oxlintrc.json`：測試和它們的輔助檔、合約測試，以及範例筆記庫、大型 Canvas 和效能測試的筆記，不要為了介面文字加進去。真的不是介面文字的（例如語言自己的名稱、存檔格式的一部分），在那一行加 lint 例外註解並寫明原因。
- **寫進筆記庫的檔名**（「未命名」、衝突副本、匯入的副本）放在 `apps/web/src/app/vault/file-names.messages.ts`，建立檔案的當下用介面語言取名。`@kushi/core` 和 `adapters/` 要取名時，由呼叫的人把字傳進去（`copyMark`、`untitled`），沒有預設值。檔案建立之後不能靠這些字認它或做判斷，別的裝置可能用別的語言；衝突副本只靠 `COPY_MARK` 的格式認。`pnpm check:static` 會檢查每種語言的翻譯符合那個格式，也沒有檔名不能用的字元。
- **伺服器的網頁**每個請求各有自己的 `t`，由 `apps/server/src/auth/language.ts` 的 `interfaceOf(request)` 給；`html` 寫出來的文字已經 escape。語言看網址的 `ui_locales`，app 開啟這些頁面時都要帶上；沒有或不支援才看 `Accept-Language`。頁面之間用 `inLanguage` 把它帶下去，不存 cookie。頁面裡的 script 用 `page-script.messages.ts`。新的區域加進 `language.ts` 的 `AREAS`。

### 加一種語言

1. `packages/core/src/lib/i18n/language.ts` 的 `LANGUAGES` 加一列：語言代碼，和它自己的名稱。
2. 在 `packages/core/src/translations/<語言>/` 寫 `guide.md`，`pnpm check:static` 會列出還缺哪些翻譯。
3. 漢字的寫法和台灣不同時（例如簡體中文、韓文），在 `apps/web/src/app/styles/tokens.css` 加 `:root:lang(<語言>)` 的字型順序，伺服器網頁的在 `apps/server/src/auth/pages.ts` 的 `STYLE`。

設定頁、`index.html`、service worker 都照這個清單，不用改。選語言只比對主要的語言，不看地區（`zh-CN` 得到 `zh-Hant`）；同一個語言要有兩種寫法時，`matchLanguage` 要先改。

## 瀏覽器支援

- 預設可以使用 Baseline Newly available（新近可用）的功能，不寫 polyfill，也不寫 fallback。
- Chromium 限定的 API，例如 File System Access、EditContext，只能用在本機模式（local mode）。
- 本機模式只支援電腦上的 Chromium。其他部分在 Firefox 上也要能用（CI 有 `firefox` job）。手機（包括 iOS Safari）只走遠端模式（remote mode），所以遠端模式的程式碼不能依賴 Chromium 限定的 API。
- 正式的 build 把所有 CSS 放進同一個檔案（`apps/web/vite.config.ts` 的 `codeSplitting`），順序才會和 `pnpm dev`、測試相同：同樣權重（specificity）的規則由後面的贏，拆成好幾個檔案時順序會變。CI 用 `scripts/verify-dist.ts` 檢查。
- 寫 HTML、CSS 或使用瀏覽器 API 之前，先查 `modern-web-guidance` skill，確認寫法是否現代、是否在 Baseline 範圍內。

## 語言

- 識別字、程式碼註解、commit message 都用英文，介面文字的原文也是（見「介面文字」）。
- PR 的標題和說明用繁體中文，識別字、指令、檔名照原樣保留。
- `GLOSSARY.md`、ADR、`docs/` 底下的文件用繁體中文。
- 領域概念的命名照 `GLOSSARY.md`。每個詞條都附有英文名稱，程式碼就用那個英文名稱。
