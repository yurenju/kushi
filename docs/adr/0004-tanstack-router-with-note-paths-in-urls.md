# 用 TanStack Router 的 file-based routing，網址帶著筆記路徑

Kushi 主要由 AI agent 開發，希望打錯路由路徑或參數時直接編譯失敗，跟 [ADR 0003](0003-own-result-library-instead-of-effect.md) 的想法一致。TanStack Router 對路徑、path params、search params 和 `<Link to>` 都有完整的型別，而且是 TanStack Start 的基礎，之後若需要 server function，可以升級到 Start，路由程式碼繼續沿用。所以 client-side router 選用 TanStack Router，並採用 file-based routing（`@tanstack/router-plugin`）：每個路由一個檔案，放在 `src/app/routes/`，由 plugin 產生 `src/app/routeTree.gen.ts`。

選 router，主要是為了讓開啟的筆記出現在網址裡：點 `[[ ]]` 跳轉時會推進瀏覽器的 history，上一頁、下一頁不用自己寫，M2 上手機後也能拿網址分享或加書籤。筆記的網址是 `/n/<筆記路徑>`（筆記路徑 / Note Path，見 [GLOSSARY](../../GLOSSARY.md)），副檔名照實保留，例如 `/n/日記/2026-12-10.md`。網址跟檔案一對一，之後的 `.canvas` 也能用同一種形狀。路由層用 splat param 接整段路徑。

（2026-12-24 補充）原本還打算加上 `/id/<筆記 ID>`，用寫在 frontmatter 的 ID 讓連結在筆記搬移、改名後仍然有效。後來覺得不需要，決定不做（#19），所以筆記搬移或改名之後，舊的網址會找不到筆記。

（2026-12-23 補充）手機版面的目錄頁另有 `/f/<目錄路徑>`（最上層是 `/f`），讓系統返回能一層層退，見[設計系統](../design-system.md)的 MobileShell。目錄和筆記分開寫，因為目錄名稱也可能以 `.md` 結尾。

（2026-12-24 補充）還沒有每日筆記的一天是 `/day/<YYYY-MM-DD>`，例如 `/day/2026-12-24`。那天已經有筆記時，用 replace 導向那篇的 `/n/<筆記路徑>`，所以有筆記的一天只有一個網址；不是真的日期就當作找不到筆記。在這一頁開始寫、筆記建立之後，網址也用 replace 換成筆記的，歷史裡不多一筆，上一頁不會回到 `/day/`。這時編輯器不能重新建立，否則游標、復原和正在組的字都會不見，所以 `/n/` 和 `/day/` 共用一個元件（`vault/note-or-day.tsx` 的 `NoteOrDay`），由它決定畫面，路由只負責網址。

（2026-12-25 補充）主區分成窗格之後（[ADR 0025](0025-the-main-area-is-a-tree-of-panes-the-address-names-the-one-in-use.md)），所有路由都只負責網址：網址說的是正在用的窗格放什麼，畫面由窗格決定。每種畫面仍然各自打包成一個 chunk，但拆在 `panes/pages.ts`，不再用 `autoCodeSplitting`；路由的 `component` 只是讓 router 在換網址之前先載入那個 chunk，沒有 `Outlet` 會畫它。

（2026-12-26 補充）電腦上打開 `/` 時還原上次的版面，再用 replace 把網址換成正在用的窗格的，歷史裡不多一筆；沒有存下的版面時才停在 `/`。其他網址打開時只照網址，不還原。手機版面的 `/` 一直是清單頁。

（2026-12-27 補充）手機版面的任務內頁是 `/tasks/<任務 ID>`。用 ID 不用標題，因為標題會改，也可能重複。窗格的狀態裡，它和任務頁是同一種畫面，只多記一個任務；電腦版面打開這個網址，是任務頁的清單展開那個任務。

（2026-12-29 補充）一週有自己的網址 `/week/<YYYY-MM-DD>`，不再是 `/tasks?view=week`。它和每日筆記、`/day/` 一樣是看某一段日子，看的是哪一週要能重新整理和加書籤；寫哪一天，不寫第幾週，換成「日」時才知道是哪一天。舊的 `/tasks?view=week` 用取代的方式換成今天所在的那一週，不多一筆上一頁；存在這台裝置的窗格版面也這樣換。一個月的網址是 `/month/<YYYY-MM>`，手機和窄的窗格裡選了哪一天寫在 `?day=<YYYY-MM-DD>`，沒寫時這個月是今天，其他月是 1 號。

找不到筆記（路徑不存在）屬於預期錯誤，畫面上要顯示「找不到筆記」，不能當成缺陷。

## Considered Options

- **React Router（data mode）**：同樣成熟，社群更大。但路徑與參數的型別要另外產生或手寫；它的 framework mode 在 Cloudflare 上不支援 SPA mode，往上升級的路線不如 TanStack Router 到 Start 直接。[研究報告](../research/2026-12-frontend-architecture-on-cloudflare.md)建議先做原型比較，但 TanStack Router 在型別安全上的優勢已經足夠，所以沒有做。
- **TanStack Router 的 code-based routing**：型別安全跟 file-based 一樣，也沒有產生的檔案。但官方不建議大多數 app 用它，Start 的文件也只寫 file-based，升級時大概要改寫。
- **網址不帶筆記，開啟哪篇筆記只放在 app 狀態裡**：比較單純，但跳轉的歷史紀錄就得自己寫，也沒辦法分享或加書籤。
- **另外給筆記一個固定的 ID，用 `/id/` 網址**：筆記搬移後書籤和外部連結仍然有效，但要在筆記的 frontmatter 寫入 ID，還要能從 ID 找到路徑。原本選了這個，後來決定不做，見上面的補充。

## Consequences

- 路由程式碼全部放在 `app/` 層：`src/app/router.tsx` 負責建立 router 並宣告 `Register`，`src/main.tsx` 只 render `<RouterProvider>`。`core/` 以下不知道 router 的存在；網址上的筆記路徑，在 `app/` 解析成 `core/` 的型別之後才往下傳。
- `routeTree.gen.ts` 要 commit，oxlint 和 oxfmt 都略過它。`pnpm check` 在型別檢查之前會先用 `tsr generate` 重新產生它；CI 在 check 之後確認它沒有未 commit 的變更。
- path params 和 search params 都是使用者改得到的外部資料，用手寫的 parser 解析：回傳 `Result`，或在參數可以省略時給預設值。不引入 schema library。
- 開啟 `autoCodeSplitting`，每個路由的元件各自打包成一個 chunk（後來改了，見上面 2026-12-25 的補充），這是 file-based routing 的預設建議；PWA 會預先快取所有 chunk，所以離線時也能切換路由。
- 網址不帶筆記庫（Vault）；之後需要支援多個筆記庫時，預留 `/v/<筆記庫 id>/...` 的形狀。游標位置不放進網址，「回到上次的位置」另外存在本機。PWA 以 standalone 模式從 `start_url: "/"` 啟動，所以本來就不能靠網址恢復上次的位置。
- 測試一律用 `createMemoryHistory` 建一個新的 router 來 render，不碰真的 `window.location`。
