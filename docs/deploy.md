# 部署

Kushi 部署在 Cloudflare Workers，只用靜態資源（Workers Static Assets），沒有 Worker 程式碼。設定在 [`wrangler.jsonc`](../wrangler.jsonc)，選擇的理由見[前端架構研究](research/2026-12-frontend-architecture-on-cloudflare.md)第 4 節。

- **正式版**：`kushi.<子網域>.workers.dev`。`main` 上的 check 通過後，`check.yml` 的 `deploy` job 執行 `wrangler deploy`。
- **PR 預覽版**：`pr-<編號>-kushi.<子網域>.workers.dev`。PR 上的 check 通過後，`preview` job 執行 `wrangler versions upload --preview-alias pr-<編號>`，並在 PR 上留一則留言，之後每次部署都更新這則留言。從 fork 發的 PR 拿不到 secrets，會跳過這個 job。
- 兩個 job 部署前都會跑 `node scripts/verify-dist.ts`，確認 build 產物裡有 manifest 和 service worker。
- 畫面上的 commit 短 hash 表示部署的是哪一版。PR 預覽版顯示的是 PR head 的 hash。

## 第一次設定、換帳號、輪替 token

執行設定精靈（wizard）。它會一步步帶你登入 Cloudflare、建立 API token、把 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 存成 GitHub secrets，最後觸發一次部署並打開網址確認：

```bash
scripts/setup-cloudflare.sh
```

需要先安裝並登入 `gh`（`gh auth login`）。

API token 的權限在 Developer Platform 底下的 Workers（舊版介面的 Workers Scripts: Edit 已標為 Legacy），另加 Account Settings: Read，範圍只限 Kushi 用的帳號。Workers 這一項分兩個階段：

- **第一次部署用 Admin**：Cloudflare 規定建立新 Worker 要 Workers Admin，Editor 會在上傳資源時被擋（`No access to the specified resource`）。帳號裡還沒有 `kushi` 這個 Worker 時，PR 預覽也會失敗（`You cannot upload a new version of a Worker that does not yet exist`），要先等 `main` 部署過一次。
- **之後降回 Editor**：Worker 建好後，把 token 改成 Editor，範圍只限 `kushi` 這個 Worker。`wrangler deploy` 和 `wrangler versions upload --preview-alias` 都已用 Editor 實測過。

wizard 會先問 Worker 存不存在：換 token 時直接給 Editor；新帳號先給 Admin，部署完再提醒你降回。

## 不做的事

- 自訂網域。
- Cloudflare Access：網址是公開的，但 app 完全跑在瀏覽器裡，伺服器上沒有私人資料。
- PR 關閉後清掉預覽網址。
