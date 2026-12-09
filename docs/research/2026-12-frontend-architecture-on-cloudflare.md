# 在 Cloudflare 上的前端架構選項（2026-12）

調查日期：2026-12-09。問題：Kushi 現在是純 client side 的 PWA，之後可能加 backend，兩個階段都部署在 Cloudflare。除了 TanStack Start，還有哪些框架、路由器（router）、全端框架（meta-framework）與部署組合可以選？各自的取捨是什麼？

來源規則：只用一手來源，也就是官方文件（多數從各專案的 GitHub 原始檔讀取，因為 tanstack.com 和 developers.cloudflare.com 擋了自動抓取）、官方 repo 的 issue / release notes，以及 npm registry（`npm view <pkg> version time`，2026-12-09 查詢）。來源編號見文末。GitHub issue 是使用者回報，不是官方立場，引用時會標明。沒有一手來源的推論會標「未經一手來源證實」或「推論」。

## 1. 背景與需求摘要

從 [docs/overview.md](../overview.md) 與 [ADR 0002](../adr/0002-write-our-own-editor.md) 整理出跟這次選擇有關的條件：

- **純 client side**：「目前的一切都在瀏覽器裡完成，不需要自己的伺服器」。本機模式透過 File System Access API 打開電腦上的目錄。
- **之後可能需要 backend**：發布、遠端同步、讓 AI agent 透過 MCP 讀寫內容。「設計時不要排除這個可能」。
- **PWA**：手機和電腦共用，遠端模式要有本機快取，離線也能編輯。
- **自己寫的編輯器**：contenteditable 加上 `beforeinput`，純核心不碰 DOM，view 層直接操作 DOM。UI 外殼用 React。
- **現有技術棧**（`package.json`）：React 19.3、Vite 8.4、TypeScript 7、Vitest 5（Node 加瀏覽器兩種 project），還沒有 router。

由這些條件推出四個評估重點：

1. **靜態產物**：能不能 build 成純靜態檔案、不需要伺服器執行環境（server runtime）就能部署？
2. **長出 backend 的路徑**：之後加 backend 時，是在同一個專案裡寫伺服器函式（server function），還是另開一個 Worker？
3. **Service worker 整合**：PWA 外掛能不能順利套上？
4. **SSR 會不會礙事**：File System Access API 只存在於瀏覽器。只要框架會在伺服器端或 build 時渲染（server-side rendering，SSR）某些元件，那些元件就必須寫成 SSR-safe。

一項跟框架無關、但限制整體設計的瀏覽器事實：`showDirectoryPicker()` 在 Chrome 86+ 與 Chrome Android 132+ 可用，Firefox 和 Safari（包含 iOS）都不支援，而且仍標為 experimental [S40]。`navigator.storage.getDirectory()`（OPFS）則四大瀏覽器都支援 [S40]。換句話說，iPhone 上的 Kushi 不管選哪個框架，都只能走遠端模式加本機快取。

## 2. 比較表

| 方案                                                           | 純靜態 SPA 部署                                                  | PWA / service worker 整合                                               | 之後加 backend                                                               | Cloudflare 支援                                                            | 成熟度（npm latest，發佈日）                                                          | 對 Kushi 的風險                                                                                                                                  |
| -------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. Vite SPA + TanStack Router**，backend 另寫 Worker（Hono） | 可以，本來就是                                                   | 最單純：`vite-plugin-pwa` 2.0.0 支援 Vite 8 [S30]                       | 同一個 Vite 專案加一個 Worker 入口（`@cloudflare/vite-plugin`），或另開 repo | Cloudflare 官方 React + Vite 指南就是這個組合 [S20]                        | `@tanstack/react-router` 1.171.0（2026-12-05）                                        | 低。之後要改用 TanStack Start 時，路由程式碼可以沿用 [S2]                                                                                        |
| **B. Vite SPA + React Router data mode**，backend 另寫 Worker  | 可以                                                             | 同 A                                                                    | 同 A                                                                         | 同 A；Cloudflare 對 SPA 也建議走這條 [S21]                                 | `react-router` 8.5.4（2026-12-09）                                                    | 低                                                                                                                                               |
| **C. TanStack Start（SPA mode／prerender）**                   | 可以：只 prerender root，輸出 `/_shell.html` [S1]                | 沒有官方 PWA 整合，`vite-plugin-pwa` 有幾個未解的 issue [S31][S32][S33] | 同一個專案寫 server function / server route，部署成 Worker                   | Cloudflare 是官方 hosting 夥伴，Cloudflare 也有官方指南 [S3][S22]          | `@tanstack/react-start` 1.170.1（2026-12-05）；1.169 是第一個穩定版（2026-10-12）[S4] | 中。SPA mode 加 Cloudflare 外掛時，shell 會被渲染成完整頁面（使用者回報，未修）[S5]；直接開深層路由會出現 hydration 錯誤（使用者回報，未修）[S6] |
| **D. React Router v8 framework mode**                          | 可以（`ssr:false`），但 Cloudflare 外掛**不支援** SPA mode [S21] | 有 `@vite-pwa/react-router` 0.0.6（2026-10 才發布）[S34]                | 改成 `ssr:true`，或用 `unstable_api-only` 模式 [S12]                         | Cloudflare 有官方指南；Cloudflare Vite 外掛文件標為「官方支援」[S21][S23]  | `@react-router/dev` 8.5.4                                                             | 中。SPA mode 仍要求 root 是 SSR-safe [S10]；靜態和 Worker 兩條路要不同的 build 設定                                                              |
| **E. Next.js**（vinext／OpenNext／static export）              | `output: "export"` 可以 [S13]                                    | 未查到官方整合                                                          | 從 static export 改成 vinext 或 OpenNext，等於換部署模式                     | Cloudflare 現在推薦 vinext（beta），OpenNext 只建議維護既有專案 [S24][S25] | `next` 16.5.1；`vinext` 1.4.8；`@opennextjs/cloudflare` 1.20.20                       | 高。打包工具是 Turbopack 而不是 Vite [S14]，跟現有的 Vite / Vitest 工具鏈分家                                                                    |
| **F. Astro + React island**                                    | 可以（預設就是靜態），React 用 `client:only` [S16]               | `@vite-pwa/astro` 2.0.5                                                 | 加上 `@astrojs/cloudflare` adapter，改成 on-demand rendering [S17]           | 有官方 adapter，Cloudflare 也有官方指南 [S17][S26]                         | `astro` 7.4.14；`@astrojs/cloudflare` 14.4.10                                         | 中。Astro 是為內容網站設計的 [S26]，整個 app 等於塞在單一 island 裡。比較適合用在之後的「發布」                                                  |
| **G. Waku**                                                    | 可以（`static: true` 或靜態部署）[S18]                           | 未查到官方整合                                                          | 同一個專案改用 server-capable adapter                                        | 有 Cloudflare adapter，Cloudflare 也有指南 [S18][S27]                      | `waku` 1.0.0-rc.6，**還沒有穩定版**                                                   | 高。以 React Server Components（RSC）為核心；no-SSR 功能還是 `unstable_` [S19]                                                                   |
| **H. RedwoodSDK**                                              | README 只講 server-first，**沒有找到**純靜態輸出的說明 [S28]     | 未查到                                                                  | 本身就是 Worker                                                              | 只支援 Cloudflare（workerd）[S28]                                          | `rwsdk` 1.7.5（2026-10-22）；peer 依賴仍是 `@cloudflare/vite-plugin` ^1.26            | 高。跟「先純 client」的前提相衝突                                                                                                                |
| **vinxi**                                                      | —                                                                | —                                                                       | —                                                                            | —                                                                          | 0.5.11，最後發佈 2026-01-19                                                           | 不考慮：TanStack Start 已經不依賴它（從 `@tanstack/react-start` 的 dependencies 確認）                                                           |

## 3. 各候選詳述

### C. TanStack Start（基準）

**狀態**：官方文件寫「TanStack Start is stable」，並指出 `@tanstack/react-start` 1.169 是 release candidate 之後第一個穩定版 [S4]。npm 上 1.169.0 的發佈時間是 2026-10-12，latest 是 1.170.1（2026-12-05）。使用 Vite 時要求 Vite 8 [S4]，peer 依賴是 `vite >=8.0.0`，跟 Kushi 現在的版本相符。注意：Start 的版本號從 2025 年就是 1.x，所以光看版本號判斷不出穩定性，要以文件的聲明為準。

**純 client 的部署**：SPA mode（`tanstackStart({ spa: { enabled: true } })`）在 build 之後多一個 prerender 步驟，**只渲染 root route**，原本放匹配路由的位置改成渲染 pending fallback，輸出 `/_shell.html` [S1]。文件說：「A CDN that can serve static assets is all you need」[S1]。另外也有整站的 static prerendering 選項 [S7]。還有 Selective SSR，可以逐個 route 設定 `ssr: false`，或用 `defaultSsr: false` 全部關掉 [S8]。

- root route 在 build 時會跑一次 SSR，所以 **root 元件和 root loader 必須 SSR-safe** [S1]。子路由元件在 SPA mode 下不會被伺服器渲染 [S8]。
- Cloudflare 的 SPA fallback 預設找 `/index.html` [S29]，Start 的預設輸出卻是 `/_shell.html`。有一個 issue 回報這在 Cloudflare Pages 上會出問題，維護者建議把 `prerender.outputPath` 設成 `index.html`，而且該 issue 還開著，當作文件待辦 [S5b]。

**長出 backend**：這是 Start 主打的價值。SPA mode「pairs very nicely with server functions and/or server routes」，部署時把 `/_serverFn/*`、`/api/*` 轉給伺服器處理，其他路徑才 fallback 到 shell [S1]。部署到 Cloudflare 時使用 `@cloudflare/vite-plugin`，在 `wrangler.jsonc` 裡設定 `main: "@tanstack/react-start/server-entry"`。如果要匯出 Durable Objects、Queues、Cron，可以寫自訂的 server entry [S3][S22]。

**Cloudflare 支援**：TanStack 文件把 Cloudflare 列為三個「Official Hosting Partners」之一 [S3]。Cloudflare 的框架指南也有 TanStack Start 一頁，但註明不支援 Rsbuild 版本 [S22]。Cloudflare Vite 外掛文件把 TanStack Start 列為「Official support」[S23]。

**已知問題（GitHub issue，使用者回報，2026-12 仍未關閉）**：

- [#7740](https://github.com/TanStack/router/issues/7740)：同時開 SPA mode 和 `@cloudflare/vite-plugin` 時，`_shell.html` 會包含 `/` 路由的內容和 loader 資料。拿掉 Cloudflare 外掛就恢復正常。留言分析的原因是 prerender 時用來辨識 shell 的環境變數沒有傳進 workerd [S5]。
- [#6455](https://github.com/TanStack/router/issues/6455)：SPA mode 部署到 Cloudflare 並設定 `not_found_handling: "single-page-application"` 之後，直接開非 root 路由會出現 React #418 hydration 錯誤 [S6]。

**PWA**：Start 的文件裡沒有 service worker 相關內容（在 TanStack/router 的 `docs/` 搜尋 "service worker" 沒有結果）。`vite-plugin-pwa` 那邊，「Add TanStack Router and Start examples」(#917) 還開著 [S32]；#902 回報 Start／Vinxi 的 client build 也設了 `ssr: true`，導致外掛不產生 service worker [S31]；#940 回報 Vite 8 在 `sharedConfigBuild` 下會每個 build environment 各產生一次 service worker [S33]。#902 提到的是 Vinxi 時代的行為，現行的 Start 是否仍然如此，**未經一手來源證實**。

**對 Kushi**：一開始就把 backend 的路接好，這點最有吸引力。代價是現在就要承擔 SSR 框架的複雜度：root 必須 SSR-safe、要處理 shell 檔名、PWA 外掛要自己試，還有兩個未修的 SPA × Cloudflare bug。

### A. Vite SPA + TanStack Router（library 用法）

**純 client**：TanStack Router 的 Vite 安裝方式是在 `vite.config.ts` 加 `tanstackRouter({ target: 'react', autoCodeSplitting: true })`，而且要放在 `@vitejs/plugin-react` 之前 [S9]。產物就是一般的 Vite SPA。

**跟 Start 的關係**：Start 的文件明說「TanStack Start relies 100% on TanStack Router for its routing system」。文件也說，如果確定不需要 SSR、streaming、server function 等功能，「you may want to consider using TanStack Router alone」[S2]。所以先用 TanStack Router，之後真的要 server function 時再升級成 Start，路由定義不必重寫。實際的遷移成本**未經一手來源證實**：沒有找到「Router → Start」的官方遷移指南，只有 Next.js → Start 和 RC → 穩定版的指南。

**長出 backend**：見第 4 節。同一個 Vite 專案加一個 Worker 入口，或另開一個 Worker 專案。用 Hono 寫 API 的話，可以用 Hono RPC 讓 client 拿到型別 [S38]。

**成熟度**：`@tanstack/react-router` 1.171.0（2026-12-05），`@tanstack/router-plugin` 1.170.1。

### B. Vite SPA + React Router（data mode）

React Router 有三種模式：declarative、data、framework。Data mode 用 `createBrowserRouter` 搭配 `RouterProvider`，提供 loader、action、pending 狀態；framework mode 則是「wraps Data Mode with a Vite plugin」[S11]。Cloudflare 的 React Router 指南直接說：「If you wish to use React Router in an SPA then we recommend starting with the React template and using React Router as a library」[S21]。

**成熟度**：React Router v8.0.0 在 2026-06-17 發佈，最低需求是 Node 22.22、React 19.2.7、Vite 7，而且改成只發 ESM。官方打算每年出一個 major 版本，v9 預計在 2027 年 5 月左右 [S15]。latest 是 8.5.4（2026-12-09），v7 仍在出維護版（7.18.7，2026-11-24）。

跟 A 的取捨（推論）：功能上兩者都夠用。TanStack Router 的優勢是之後能直接升級到 Start；React Router 的優勢是之後能升級到自己的 framework mode。但 framework mode 在 Cloudflare 上不支援 SPA mode（見 D），升級時等於直接走到 SSR。

### D. React Router v8 framework mode（原 Remix）

**純 client**：在 `react-router.config.ts` 設 `ssr: false`，build 時會把 root route 渲染成 `index.html`，然後把 `build/client` 部署到任何靜態主機 [S10]。文件特別提醒：「your routes need to be SSR-safe. That means you can't call `window` or other browser-only APIs during the initial render, even when server rendering is disabled」[S10]。這對 Kushi 不利，因為打開目錄、讀取 handle 都是瀏覽器限定的 API。

**Cloudflare**：Cloudflare 指南寫明「SPA mode is not currently supported when using the Cloudflare Vite plugin. Prerendering is supported in React Router v8」[S21]。v8 移除了 React Router 自己的 Cloudflare dev proxy，改用 `@cloudflare/vite-plugin` [S15]。SSR 模式下，loader / action 可以從 `context.cloudflare.env` 讀到 binding，也可以在 `workers/app.ts` 匯出 Durable Objects [S21]。

**長出 backend**：可以從 `ssr:false` 改成 `ssr:true`，或改用實驗中的 `ssr: "unstable_api-only"`。後者保留伺服器端的 loader 與 action，但不渲染文件，產物是 root-only 的 shell 加一個 request handler，還可以用 `unstable_apiServerOrigin` 指向另一個 API origin [S12]。後者標為 experimental，可能在 minor 或 patch 版本中變動 [S12]。

**PWA**：vite-pwa 團隊 2026-10-30 才發布 `@vite-pwa/react-router`，目前是 0.0.6，peer 依賴 `@react-router/dev ^8.1.0`，建在他們 fork 的 Workbox 上 [S34]。

### E. Next.js（vinext／OpenNext／static export）

- **純靜態**：`output: "export"` 可以產生靜態檔案，但不支援 Server Actions、依賴 Request 的 Route Handler、Rewrites、Redirects、Headers、ISR 等功能 [S13]。
- **Cloudflare**：Cloudflare 現在「recommends vinext as the default way to run Next.js applications on Cloudflare Workers」，並說明「vinext is in beta」[S24]。vinext 是 Cloudflare 做的 Vite 外掛，重新實作了 Next.js 的 API。npm 上的 `vinext` 版本號已經是 1.4.8，跟文件的 beta 說法不一致，以文件為準。OpenNext 的頁面寫「Cloudflare recommends vinext instead of OpenNext for new Next.js applications」，只建議用來維護既有專案 [S25]。`@opennextjs/cloudflare` 是 1.20.20，需要 `nodejs_compat` [S25]。
- **工具鏈**：Next.js 16 的預設打包工具是 Turbopack [S14]，跟 Kushi 的 Vite 8 / Vitest 5 分家。如果走 vinext 雖然又回到 Vite，但它是 beta 的重新實作。
- **對 Kushi（推論）**：Next 的價值在 RSC、ISR、Server Actions，這些都是 server-first 的能力，跟「先純 client」的前提不合，而且換工具鏈的成本最高。不建議。

### F. Astro

- **純靜態**：Astro 預設就是靜態輸出。「If you're using Astro as a static site builder, you don't need an adapter」[S17]。React 元件可以用 `client:only="react"`，完全跳過伺服器渲染 [S16]。
- **Cloudflare**：`@astrojs/cloudflare` 14.4.10 是建在 `@cloudflare/vite-plugin` 上的 adapter，預設用 workerd 做 prerender，也可以存取 Durable Object [S17]。Cloudflare 的指南把 Astro 定位成「designed for creating websites that display large amounts of content」[S26]。
- **對 Kushi（推論）**：如果把整個 app 做成一個 `client:only` island，Astro 等於只是包在 SPA 外面的一層殼，路由還是得另外選。真正的價值在第二階段的「發布」：把筆記庫的一部分輸出成靜態網站，正是 Astro 的強項。發布功能可以做成另一個專案或另一個 Worker，跟 app 本身的框架選擇分開。

### G. Waku

- **狀態**：`waku` latest 是 1.0.0-rc.6（2026-12-07），還沒有穩定版。注意：npm 上有一個 2017 年發佈的 `waku@1.0.0`，那是同名套件的歷史版本，不是現在這個框架。
- **純靜態**：有「Static Deployments」指南，可以只部署 `dist/public` [S18]；也可以在 Cloudflare adapter 用 `static: true` [S18b]。no-SSR 功能叫 `unstable_noSsr`，標為 Experimental [S19]。
- **對 Kushi（推論）**：以 RSC 為核心（README 說 Server Components 是 optional），peer 依賴鎖 `react ~19.3.1`。對純 client 的 app 來說，RSC 沒有帶來實際好處。

### H. RedwoodSDK

- README 的自我定位是「server-first React framework」，「(For Cloudflare (workerd) only)」，提供 RSC、Server Functions 與伺服器端路由 [S28]。Cloudflare 有官方指南 [S27]。
- `rwsdk` 1.0.0 在 2026-03-11 發佈，latest 是 1.7.5（2026-10-22）。peer 依賴是 `@cloudflare/vite-plugin ^1.26.1`，還沒跟上 2026-12-08 剛發佈的 v2。
- 在 README 中**沒有找到**純靜態或 SPA 輸出的說明。
- **對 Kushi（推論）**：等於一開始就有伺服器，違反「從 client side 開始」的原則。如果之後 backend 變成重心（例如即時同步），可以再評估。

### 其他

- **vinxi**：TanStack Start 早期用的伺服器工具組。最後一版 0.5.11 發佈於 2026-01-19，而現在的 `@tanstack/react-start` 已經不依賴它。不列入考慮。
- **Hono**（只用在 backend）：5.0.0 在 2026-12-08 發佈，是 major 版本，改成只發 ESM，runtime adapter 拆成獨立的 `@hono/*` 套件 [S37]。Hono 官方的 Cloudflare 起始範本用 Vite 加 `@cloudflare/vite-plugin` 和 `cf` CLI，並註明「The `cf` CLI is in beta」[S39]。

## 4. Cloudflare 部署面

### Workers Static Assets 和 Pages

Cloudflare Pages 文件的開頭寫：「For new static sites and full-stack applications, start with Cloudflare Workers」[S35]。遷移指南則說 Workers 比 Pages 多了 Durable Objects、Workflows、Containers、Cron Triggers，而且靜態資源請求同樣免費 [S36]。**結論：新專案直接用 Workers Static Assets**。Pages 沒有被標為 deprecated，但官方已不建議新專案使用。

計費與限制：

- 命中靜態資源的請求「free and unlimited」，只有呼叫到 Worker script 才計費 [S41]。
- 免費方案用 `run_worker_first` 時，符合的請求超過免費額度後會直接回 429，不會退回去服務靜態資源 [S41]。
- 每個 Worker 版本最多 20,000 個檔案（Paid 方案 100,000 個），單檔上限 25 MiB [S42]。

### SPA fallback 設定

在 `wrangler.jsonc` 設定 `assets.not_found_handling: "single-page-application"`，找不到對應檔案的請求會回傳 `/index.html`（200）[S29]。有 Worker script 而且 compatibility date ≥ 2025-04-01 時，**導覽請求（navigation request，`Sec-Fetch-Mode: navigate`）不會呼叫 Worker**，直接回 HTML，以減少計費 [S43]。

由此帶來兩件要注意的事：

- 在瀏覽器網址列直接開 `/api/date` 會拿到 HTML，不會拿到 API 回應。OAuth callback 這類「導覽進來」的路徑要另外處理 [S43]。
- 想精確控制哪些路徑交給 Worker，可以用 `run_worker_first: ["/api/*", "!/api/docs/*"]`。這需要 Wrangler 4.20 或 Vite 外掛 1.7 以上 [S29]。

### `@cloudflare/vite-plugin`：讓 SPA 和 Worker 待在同一個 Vite 專案

- 用 Vite Environment API 把 Worker 跑在本機的 workerd 裡，可以直接存取 binding [S23]。
- Cloudflare 的 React + Vite 指南示範的結構是：`src/` 放 React SPA，`worker/index.ts` 放 API。`not_found_handling` 設為 SPA，所以「routes that are handled by your React SPA do not go to the Worker, and are thus free」[S20]。
- 既有的 Vite 專案可以先只加外掛做純靜態部署，之後再「Add an API Worker to an existing project」[S20]。**這正好符合「先純 client，之後長出 backend」的路線**。
- **v2 剛發佈（2026-12-08，`@cloudflare/vite-plugin` 2.0.0）**，改用 `cloudflare.config.ts` 和新的 `cf` CLI 部署，「Wrangler cannot deploy applications built with Vite plugin v2」，而且需要 Vite 7 以上 [S44]。v1 仍在出版本（1.72.1，2026-12-04）。現在 TanStack Start 和 Cloudflare 的框架指南仍然寫 `wrangler.jsonc` 加 `wrangler deploy`，也就是 v1 的寫法 [S3][S22]；`rwsdk` 的 peer 依賴也還是 v1。**現在採用的話，建議先用 v1**（推論）。

### 版本錯置（version skew）與 PWA

每個 Worker 版本有自己的 asset manifest。部署擴散期間，瀏覽器可能從新版本拿到 HTML，卻向還沒更新的節點要新的 JS chunk，結果拿到 404 [S45]。推論：PWA 的 precache 會在安裝 service worker 時一次抓齊整組資源，SPA 只要碰到 404 的 chunk，就可能被 SPA fallback 換成 HTML。service worker 的更新策略要把這個情況納入考量。這屬於 Kushi 自己的設計，**未經一手來源證實**。

### Durable Objects／D1／R2 對之後功能的影響

- **Durable Objects**：適合「collaborative editing tools」這類需要協調多個 client 的應用。SQLite 儲存已經 GA，免費方案也能用 [S46]。對 Kushi 的意義：手機和電腦同步一個筆記庫，可以用「一個筆記庫對應一個 DO」的模型（推論）。
- **D1**：單一資料庫上限 10 GB（Paid）／500 MB（Free）[S47]。適合放索引或 metadata，不適合當筆記內容的唯一來源（推論，因為 Kushi 以檔案為唯一真實來源）。
- **R2**：物件儲存，沒有 egress 費用 [S48]。適合放附件和發布出去的靜態檔案（推論）。
- **MCP**：Cloudflare 支援部署 remote MCP server，使用 Streamable HTTP 加 OAuth [S49]。
- **關鍵限制（推論）**：本機模式的筆記庫存在使用者電腦上，Worker 讀不到。MCP、發布、同步要能運作，前提是筆記內容已經同步到雲端（R2 / DO / wspc drive）。這是資料架構的決定，跟選哪個前端框架無關。不管選哪個框架，backend 都得另外設計儲存層。所以「框架有沒有 server function」對這些功能的幫助有限。

## 5. 針對 Kushi 的建議與尚待決定的問題

### 建議（推論，依據上面的一手資料）

**採用方案 A：Vite SPA + TanStack Router + `vite-plugin-pwa`，部署到 Workers Static Assets。** 現在先做純靜態部署；之後要 backend 時，在同一個 Vite 專案用 `@cloudflare/vite-plugin` 加一個 `worker/` 入口（用 Hono 寫）。理由：

1. **跟現狀相容**：不需要 SSR，所以 File System Access API、自寫編輯器、root 元件都不必考慮 SSR-safe；Vitest 的 Node／瀏覽器兩種 project 也不受影響。
2. **PWA 最單純**：`vite-plugin-pwa` 支援 Vite 8，沒有 SSR 框架在多個 build environment 下的那些 issue [S31][S33]。
3. **Cloudflare 官方背書**：Cloudflare 的 React + Vite 指南就是這個結構 [S20]，React Router 指南對 SPA 也建議這樣做 [S21]。
4. **之後升級的路留著**：Start 100% 建立在 TanStack Router 上 [S2]。如果哪天真的想要 server function 和型別安全的 RPC，可以升級成 Start；不升級的話，Hono RPC 也能提供型別 [S38]。
5. **避開兩個已知問題**：TanStack Start 的 SPA mode 搭配 Cloudflare 外掛，目前有兩個未修的 issue [S5][S6]。

**TanStack Start 什麼時候值得重新評估**：(a) #7740、#6455 修好了，而且 vite-pwa 有官方的 Start 範例 [S32]；(b) 發布功能需要伺服器端渲染的頁面，而且希望跟 app 放在同一個專案。

**發布功能**可以另外考慮 Astro（靜態輸出加 Cloudflare adapter）[S17]，做成獨立的專案或 Worker，跟 app 的框架分開。

### 尚待決定

1. **Router 選 TanStack Router 還是 React Router（data mode）？** 這次的資料不足以分出高下。前者能升級到 Start；後者的 framework mode 在 Cloudflare 上不支援 SPA mode [S21]。建議先寫一個小原型比較型別與 search params 的手感。
2. **`@cloudflare/vite-plugin` 用 v1（wrangler）還是 v2（`cf` CLI）？** v2 昨天才發佈，生態系還沒跟上。
3. **M1 需要部署嗎？** M1 只在電腦上的 Chromium 使用本機模式，可能根本不需要部署（推論）。部署設定也許可以延到 M2（手機）。
4. **同步與 MCP 的儲存層**：DO、R2、D1 還是 wspc drive？這比框架選擇更早需要決定，而且值得寫一份 ADR。
5. **service worker 更新策略**：要如何避開 version skew [S45]？

## 6. 來源

TanStack（tanstack.com 擋自動抓取，改讀 GitHub 原始檔 `TanStack/router`，main 分支）：

- [S1] SPA mode — https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/spa-mode.md （發佈於 https://tanstack.com/start/latest/docs/framework/react/guide/spa-mode）
- [S2] Start Overview — https://github.com/TanStack/router/blob/main/docs/start/framework/react/overview.md
- [S3] Hosting — https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/hosting.md
- [S4] Migrate from the Release Candidate — https://github.com/TanStack/router/blob/main/docs/start/framework/react/migrate-from-release-candidate.md
- [S5] Issue #7740（使用者回報）— https://github.com/TanStack/router/issues/7740
- [S5b] Issue #5619（使用者回報與維護者留言）— https://github.com/TanStack/router/issues/5619
- [S6] Issue #6455（使用者回報）— https://github.com/TanStack/router/issues/6455
- [S7] Static Prerendering — https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/static-prerendering.md
- [S8] Selective SSR — https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/selective-ssr.md
- [S9] Router: Installation with Vite — https://github.com/TanStack/router/blob/main/docs/router/installation/with-vite.md

React Router（`remix-run/react-router`，main 分支）：

- [S10] Single Page App (SPA) — https://github.com/remix-run/react-router/blob/main/docs/how-to/spa.md
- [S11] Picking a Mode — https://github.com/remix-run/react-router/blob/main/docs/start/modes.md
- [S12] Rendering Strategies（API-only Mode）— https://github.com/remix-run/react-router/blob/main/docs/start/framework/rendering.md
- [S15] CHANGELOG v8.0.0 — https://github.com/remix-run/react-router/blob/main/CHANGELOG.md#v800

Next.js（`vercel/next.js`，canary 分支）：

- [S13] Static Exports — https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/static-exports.mdx
- [S14] Turbopack — https://github.com/vercel/next.js/blob/canary/docs/01-app/03-api-reference/08-turbopack.mdx

Astro（`withastro/docs`）：

- [S16] Template directives（`client:only`）— https://github.com/withastro/docs/blob/main/src/content/docs/en/reference/directives-reference.mdx
- [S17] `@astrojs/cloudflare` — https://github.com/withastro/docs/blob/main/src/content/docs/en/guides/integrations-guide/cloudflare.mdx

Waku（`wakujs/waku`）：

- [S18] Static Deployments — https://github.com/wakujs/waku/blob/main/docs/guides/static-deployments.mdx
- [S18b] README（Deployment / Cloudflare Workers）— https://github.com/wakujs/waku/blob/main/README.md
- [S19] No SSR and Static Fallbacks — https://github.com/wakujs/waku/blob/main/docs/guides/no-ssr.mdx

Cloudflare（developers.cloudflare.com 擋自動抓取，改讀 `cloudflare/cloudflare-docs` 的 production 分支，路徑對應線上網址）：

- [S20] React + Vite — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/react.mdx （https://developers.cloudflare.com/workers/framework-guides/web-apps/react/）
- [S21] React Router — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/react-router.mdx
- [S22] TanStack Start — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/tanstack-start.mdx
- [S23] Vite plugin — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/vite-plugin/index.mdx
- [S24] Next.js（vinext）— https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/nextjs.mdx
- [S25] OpenNext adapter — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/opennext.mdx
- [S26] Astro — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/astro.mdx
- [S27] RedwoodSDK — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/redwoodsdk.mdx ；Waku — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/framework-guides/web-apps/more-web-frameworks/waku.mdx
- [S29] Static Assets：Single Page Application — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/static-assets/routing/single-page-application.mdx
- [S35] Pages 概覽與「workers-for-new-projects」片段 — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/pages/index.mdx 、https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/pages/workers-for-new-projects.mdx
- [S36] Migrate from Pages to Workers — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/static-assets/migration-guides/migrate-from-pages.mdx
- [S41] Static Assets：Billing and Limitations — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/static-assets/billing-and-limitations.mdx
- [S42] Workers Platform Limits — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/platform/limits.mdx
- [S43] Navigation requests 片段 — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/partials/workers/navigation_requests.mdx
- [S44] Vite plugin：Migrate from v1 to v2 — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/vite-plugin/v2-beta.mdx
- [S45] Version skew and static assets — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/versions-and-deployments/version-skew.mdx
- [S46] Durable Objects 概覽 — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/durable-objects/index.mdx
- [S47] D1 Limits — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/d1/platform/limits.mdx
- [S48] R2 概覽 — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/r2/index.mdx
- [S49] Agents：Model Context Protocol — https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/agents/model-context-protocol/index.mdx

其他：

- [S28] RedwoodSDK README — https://github.com/redwoodjs/sdk/blob/main/README.md
- [S30] vite-plugin-pwa 2.0.0（npm，peer 依賴 `vite ^3 … ^8`）— https://www.npmjs.com/package/vite-plugin-pwa ；release v2.0.0 — https://github.com/vite-pwa/vite-plugin-pwa/releases
- [S31] vite-plugin-pwa #902 — https://github.com/vite-pwa/vite-plugin-pwa/issues/902
- [S32] vite-plugin-pwa #917 — https://github.com/vite-pwa/vite-plugin-pwa/issues/917
- [S33] vite-plugin-pwa #940 — https://github.com/vite-pwa/vite-plugin-pwa/issues/940
- [S34] `@vite-pwa/react-router`（npm 0.0.6）與 vite-plugin-pwa #809 維護者留言 — https://github.com/vite-pwa/react-router 、https://github.com/vite-pwa/vite-plugin-pwa/issues/809
- [S37] Hono v5.0.0 release notes — https://github.com/honojs/hono/releases/tag/v5.0.0
- [S38] Hono RPC — https://github.com/honojs/website/blob/main/docs/guides/rpc.md
- [S39] Hono：Cloudflare Workers — https://github.com/honojs/website/blob/main/docs/getting-started/cloudflare-workers.md
- [S40] MDN browser-compat-data（`Window.showDirectoryPicker`、`StorageManager.getDirectory`）— https://github.com/mdn/browser-compat-data/blob/main/api/Window.json 、https://github.com/mdn/browser-compat-data/blob/main/api/StorageManager.json

npm 版本與時間（2026-12-09 用 `npm view <pkg> version time --json` 查詢）：`@tanstack/react-start` 1.170.1（2026-12-05；1.169.0 為 2026-10-12）、`@tanstack/react-router` 1.171.0、`react-router`／`@react-router/dev` 8.5.4（2026-12-09；8.0.0 為 2026-06-17）、`next` 16.5.1（2026-12-07）、`vinext` 1.4.8、`@opennextjs/cloudflare` 1.20.20、`astro` 7.4.14、`@astrojs/cloudflare` 14.4.10、`waku` 1.0.0-rc.6、`rwsdk` 1.7.5、`vinxi` 0.5.11（2026-01-19）、`@cloudflare/vite-plugin` 2.0.1（2.0.0 為 2026-12-08；v1 線最新為 1.72.1）、`wrangler` 4.172.1、`hono` 5.0.0、`vite-plugin-pwa` 2.0.0（2026-10-03）、`@vite-pwa/react-router` 0.0.6、`@vite-pwa/astro` 2.0.5。
