# 安全設定

這份文件寫擁有者自己的 Kushi（`kushi.yurenju.me` 和這個 repo）在 GitHub、Cloudflare 和開發環境上**應該**是什麼設定、怎麼檢查，以及出事時怎麼救回來。做法的由來見 spec [#761](https://github.com/yurenju/kushi/issues/761)。

這個 repo 是公開的，所以這裡只寫預期的樣子。檢查的結果、還沒修好的嚴重漏洞、實際有哪些環境和金鑰，都不寫進 repo、issue、PR 或 CI 的 log。

## GitHub

### `main` 的規則

`main` 一律走 PR，CI 通過才能合併，擁有者也一樣。用一份沒有人能略過的 ruleset 設定（[Settings → Rules → Rulesets](https://github.com/yurenju/kushi/settings/rules)）：

| 欄位                   | 值                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Enforcement status     | Active                                                                                                         |
| Bypass list            | 空的，擁有者也不加                                                                                             |
| Target branches        | Include default branch                                                                                         |
| Restrict deletions     | 開                                                                                                             |
| Block force pushes     | 開                                                                                                             |
| Require a pull request | 開，Required approvals 填 0：只有一個人，沒有別人能核准                                                        |
| Require status checks  | 開，只加 `required`，來源選 GitHub Actions。不勾「Require branches to be up to date」，不然每次合併都要重跑 CI |

- `required` 是 `check.yml` 最後的總結 job，`check` 和所有 `chromium` 都成功才成功。改分片數量時不用動規則。它要在 `main` 上跑過一次，GitHub 才選得到。
- 「只允許擁有者更新 `main`」（Restrict updates）可有可無，因為 repo 沒有其他協作者，`pnpm security:check` 也不檢查它。要留著就放在另一份 ruleset，擁有者在那份的 bypass list 上。放在同一份的話，擁有者不在 bypass list 上就合併不了，在上面又能連 CI 一起略過。
- 這擋不住「誰按下合併」：能用擁有者帳號操作 GitHub 的 agent，也能合併 CI 通過的 PR。不合併是靠 `CLAUDE.md` 的規則。
- 它也擋不住改寫 `required` 本身的 PR，因為 CI 照 PR 裡的 `check.yml` 跑。PR 改到 `.github/` 時，合併前要看那一部分的 diff。

### 其他設定

- **Actions**（[Settings → Actions → General](https://github.com/yurenju/kushi/settings/actions)）：勾「Require actions to be pinned to a full-length commit SHA」；Workflow permissions 選 Read repository contents，不勾「Allow GitHub Actions to create and approve pull requests」。
- **Environment**（[Settings → Environments](https://github.com/yurenju/kushi/settings/environments)）：只有 `production`，只給 `main` 用，部署的 secret 只放在這裡，見 [deploy.md](deploy.md) 的「GitHub environments」。
- **Advanced Security**（[Settings → Advanced Security](https://github.com/yurenju/kushi/settings/security_analysis)）：打開 Dependabot alerts、Dependabot security updates、Secret scanning 和 Push protection。Dependabot version updates 不開 npm，避免大量 PR；`.github/dependabot.yml` 只更新 GitHub Actions。
- 沒有其他[協作者](https://github.com/yurenju/kushi/settings/access)、[deploy key](https://github.com/yurenju/kushi/settings/keys) 和 [webhook](https://github.com/yurenju/kushi/settings/hooks)。

### 套件和 action

- workflow 裡的 action 都寫完整的 commit SHA，後面用註解寫版本，因為版本標籤可以被改指到別的程式。`scripts/workflows.test.ts` 會檢查。Dependabot 每個月開一個 PR 更新。
- PR 改到 `pnpm-lock.yaml` 時，`audit.yml` 檢查已知漏洞：`dependencies` 的套件有 high 以上就失敗，開發和建置工具的只列出來。它不是合併的條件，因為新公布的漏洞不該擋住無關的 PR。平常的通知由 Dependabot 負責。
- 套件要的版本有漏洞、又還沒更新時，在 `pnpm-workspace.yaml` 的 `overrides` 指定修好的版本，並在註解寫什麼時候可以拿掉。

## 檢查設定

`pnpm security:check` 讀 GitHub、Cloudflare 和正式版的回應，和 `scripts/security/expected.ts` 的預期值比對，只印出不同的地方。它只讀取，不印出 token 或 secret 的值。

- `DIFFERENT`：和預期不同，下面寫預期和實際的值。
- `NOT READ`：讀不到，下面寫原因。讀不到不算通過。
- 有任何一項不同或讀不到，指令就以 1 結束。
- 它只看得出設定，看不出正式版的程式有沒有被換掉：「CSP fits its page」只表示網頁和 CSP 對得起來。要確認程式，看 Cloudflare 的 Deployments 是不是都對得上 `main` 的 commit。

**什麼時候跑**：每季一次，還有改過部署、金鑰、GitHub 或 Cloudflare 的設定之後。跑完順便看一次下面的手動清單。設定是刻意改的，就改 `expected.ts` 和這份文件。

**誰跑**：擁有者，在自己電腦的終端機。不要在 agent 的終端機跑，也不要把輸出貼到 issue 或 PR。1Password 核准的是[那個終端機能用整個帳號](https://www.1password.dev/cli/app-integration-security)，不只這一把 token，閒置 10 分鐘才失效。

### 第一次設定

1. 裝好 [`gh`](https://cli.github.com) 並登入（`gh auth login`）。
2. 裝好 [1Password CLI](https://www.1password.dev/cli/get-started)，在 1Password app 的 Settings → Developer 打開「Integrate with 1Password CLI」。
3. 在 Cloudflare 的 [My Profile → API Tokens](https://dash.cloudflare.com/profile/api-tokens) 建一把 token，從頭開始選權限，Token expiration 選 1 year。權限分在兩個 policy，第二個用「Add new policy」加：

   | Policy                     | 權限               | 勾選               | 用來讀什麼                                      |
   | -------------------------- | ------------------ | ------------------ | ----------------------------------------------- |
   | Account，只選 Kushi 的帳號 | Workers            | Metadata Read-only | Worker 的網域、workers.dev 和 secret 的名稱     |
   |                            | Workers R2 Storage | Read               | bucket 有沒有公開                               |
   |                            | Account API Tokens | Read               | 帳號的 token（CI 部署用的那一把）的權限和到期日 |
   | User                       | API Tokens         | Read               | 自己的 token 的權限和到期日                     |

   R2 的 Read 也讀得到附件的內容，Cloudflare 沒有更小的權限。所以這把 token 只放在 1Password，不給 agent。

4. 把 token 存進 1Password，再把 `scripts/security/op.env.example` 複製成 repo 根目錄的 `.env.security`，填上 secret reference 和帳號 ID。這個檔案不會進 git，裡面也沒有秘密。

### 執行

Windows、macOS 和 Linux 都一樣：

```bash
op run --env-file=.env.security -- pnpm security:check
```

在 WSL 裡，1Password 裝在 Windows，`op run` 沒辦法把 token 交給 WSL 的程式。改用 Windows 的 `op.exe` 讀出來，只給這個指令：

```bash
KUSHI_CHECK_TOKEN="$(op.exe read 'op://<vault>/<item>/<field>' | tr -d '\r\n')" \
  CLOUDFLARE_ACCOUNT_ID=<帳號 ID> pnpm security:check
```

`op run` 只在這個指令執行期間把 token 放進環境變數，不寫進檔案。

2027-01-01 在 WSL 用真的帳號跑過，每一項都讀得到。直接在 Windows 和 macOS 上還沒跑過。

### Cloudflare 預期的設定

- Worker 只有 `wrangler.jsonc` 裡 `routes` 的網域，沒有 workers.dev 和 preview 網址。
- Worker 的 secret 只有 `GOOGLE_CLIENT_ID` 和 `GOOGLE_CLIENT_SECRET`。註冊碼（`SETUP_CODE`、`RECOVERY_CODE`）用完就刪掉：還沒用過的 `RECOVERY_CODE` 留著，拿到它的人就進得去。
- 附件的 R2 bucket 沒有公開網址。
- 每把 API token 都有到期日。能改動 Kushi 的只有 CI 部署用的「kushi GitHub Actions」，它的權限和範圍見 [deploy.md](deploy.md)。只能用別的 R2 bucket 或 AI Gateway 的 token 不算。
- 同一個帳號裡別的專案的 token，範圍是整個帳號時也改得到 Kushi，所以會列成 `DIFFERENT`。不用的刪掉；要用的把範圍縮到自己的 Worker（Specified Workers）。縮小之後還是會列出來，因為指令不對照 Worker 的 ID。不要把它們的名稱寫進 repo。
- 正式版的 `http://` 會轉到 `https://`，app 和伺服器的頁面都有各自的 CSP。

### 手動清單

指令讀不到的，每季看一次：

- [ ] **GitHub 的登入**（[Password and authentication](https://github.com/settings/security)）：開了兩步驟驗證，用 passkey 或驗證器，不用簡訊。recovery codes 收在 1Password，另外在別的地方也有一份，因為進不去 1Password 時也要用得到。
- [ ] **GitHub 授權過的 app**（[Authorized OAuth Apps](https://github.com/settings/applications)、[Installed GitHub Apps](https://github.com/settings/installations)）：都認得，都還在用。GitHub App 只選需要的 repo，不是 All repositories。
- [ ] **GitHub 的 token 和 SSH key**（[Tokens](https://github.com/settings/tokens)、[Fine-grained tokens](https://github.com/settings/personal-access-tokens)、[SSH keys](https://github.com/settings/keys)）：都認得，都有到期日。發布用的那一把只有 blog 的 repo、只有 Contents。
- [ ] **Cloudflare 的登入**（[Authentication](https://dash.cloudflare.com/profile/authentication)）：開了兩步驟驗證，recovery codes 也是兩個地方各一份。
- [ ] **Cloudflare 的成員**（[Members](https://dash.cloudflare.com/?to=/:account/members)）：只有自己。
- [ ] **Cloudflare 的 Global API Key**（[API Tokens](https://dash.cloudflare.com/profile/api-tokens) 頁面最下面）：它能做帳號的所有事，而且不能刪除。沒有用在任何地方；曾經貼到別處就按 Change 換掉。
- [ ] **網域**（在 Cloudflare 註冊的看 [Manage Domains](https://dash.cloudflare.com/?to=/:account/domains)，其他的看註冊商的網站）：`yurenju.me` 的註冊商有兩步驟驗證，自動續約開著。網域被拿走，passkey 和登入就跟著不見。
- [ ] **信箱**（信箱服務的安全設定，是哪一個信箱看 [GitHub 的 Emails](https://github.com/settings/emails)）：GitHub 和 Cloudflare 用的信箱有兩步驟驗證，因為重設密碼靠它。
- [ ] **Kushi 的帳號頁**（[/account](https://kushi.yurenju.me/account)）：至少兩把 passkey，放在不同的地方；已授權的 app 和整合金鑰都認得，不用的撤銷。
- [ ] **claude.ai 的連接器**（[Connectors](https://claude.ai/customize/connectors)）：見下面「開發環境」。

## 開發環境

開發大多由 agent 進行。agent 可能讀到惡意的網頁、issue 或套件，被誘導去做別的事，所以它拿得到的東西只留開發 Kushi 需要的。

### 雲端

Kushi 用自己的[雲端環境](https://code.claude.com/docs/en/cloud-environments)，不和其他專案共用，因為環境裡的 token 給用那個環境的每一個 session 用。

| 設定                   | 值                                                                  | 為什麼                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Network access         | Limited                                                             | 只連得到列出來的主機                                                                                                                 |
| Allow package managers | 不勾                                                                | 預設的清單有 `*.amazonaws.com`、`storage.googleapis.com` 這種誰都能放資料的主機，資料可以從那裡流出去                                |
| Allowed domains        | `registry.npmjs.org`                                                | `pnpm install`、Corepack 下載 pnpm、`pnpm audit`                                                                                     |
|                        | `cdn.playwright.dev`、`playwright.download.prss.microsoft.com`      | 瀏覽器測試用的 Firefox                                                                                                               |
|                        | `kushi.yurenju.me`                                                  | `pnpm diagnostics` 讀 source map，把 stack 換回原始碼。攻擊測試只在本機跑，不對它做                                                  |
| Network secrets        | host `api.cloudflare.com`，只有 Workers Observability Read 的 token | 查診斷紀錄，見 [agents/diagnostics.md](agents/diagnostics.md)。token 留在 session 外面，agent 讀不到值                               |
| Environment variables  | `CLOUDFLARE_ACCOUNT_ID`、`KUSHI_LOGS_TOKEN=network-secret`          | 查診斷紀錄。第一個不是秘密，第二個是佔位值。每個 session 都讀得到環境變數，真的 token 不要放這裡                                     |
|                        | `PLAYWRIGHT_BROWSERS_PATH=/tmp/pw`                                  | Firefox 裝在這裡。預設的目錄不一定寫得進去                                                                                           |
| Setup script           | 見下面                                                              | repo 要 Node 24，容器預設是 22；pnpm 的版本由 `package.json` 決定。瀏覽器的版本跟著 repo 變，所以不在這裡裝，照 `CLAUDE.md` 的步驟裝 |

Setup script（放進 `/root/.local/bin`，因為它在 PATH 裡排在預設的 Node 22 前面）：

```bash
mkdir -p /root/.local/bin
ln -sf /opt/node24/bin/node /root/.local/bin/node
/opt/node24/bin/corepack enable --install-directory /root/.local/bin pnpm
```

- Playwright 的 Chromium 在這裡裝不起來，因為它的下載會轉到 `storage.googleapis.com`。那是誰都能放資料的主機，所以不開放（2027-01-01 決定）。瀏覽器測試改用容器裝好的 Chromium：`KUSHI_CHROMIUM_PATH=/opt/pw-browsers/chromium_headless_shell`，repo 指定的版本由 CI 跑。Firefox 裝得起來。
- GitHub 不用列：session 經過 Anthropic 的 GitHub proxy 連到專案設定的 repo，憑證留在外面。
- 部署的 token、檢查用的 token 和 1Password 都不放進雲端環境。
- 環境在專案的 Project settings → Environment 選，只有新的討論串會用到。

**GitHub 的權限**：[proxy](https://code.claude.com/docs/en/cloud-environments#github-proxy) 擋下刪分支、推標籤、GraphQL 和沒有加進 session 的 repo，實際上也擋下讀寫 environment、secret 和 Actions 的設定。它**不限制推到哪個分支**，agent 又是用擁有者的身分，所以 `main` 靠上面的 ruleset 保護。

**連接器**：雲端的討論串拿得到 claude.ai 帳號上打開的所有[連接器](https://code.claude.com/docs/en/claude-projects#get-skills-plugins-connectors-and-tools-into-threads)，不能只在一個專案關掉：

- 在討論串的 **+ → Connectors** 關掉，會存成整個帳號的預設，之後的新討論串和 claude.ai 的聊天都沒有它，直到再打開。
- repo 的 `.claude/settings.json` 寫 deny 規則，雲端的討論串[不套用](https://code.claude.com/docs/en/claude-projects#what-threads-pick-up-from-your-repositories)。

所以預期的設定是：開發 Kushi 用不到的連接器，預設都關掉，要用的時候才打開；需要一直開著的，在[連接器的設定](https://claude.ai/customize/connectors)把寫入和寄送的工具改成要先問。

### 在電腦上

agent 不直接在電腦上跑，放進 [Docker Sandbox](https://docs.docker.com/sandboxes-cli/install/)。它是一台獨立的小虛擬機，預設只看得到掛進去的目錄，[網路預設全部擋下](https://docs.docker.com/ai/sandboxes/security/defaults/)，金鑰由主機上的 proxy 加進請求。

- Windows 要 Windows 11、x64 的處理器和 Windows Hypervisor Platform，用 `winget install -h Docker.sbx` 安裝。文件沒有列出 ARM，所以 ARM 的 Windows 改用雲端環境。macOS 要 Apple silicon，Linux 是 x64 或 ARM。
- 只掛 repo 的目錄，不掛家目錄。掛進去的檔案 agent 都能改，包括 git hook 和 build script：在主機上執行 repo 裡的東西之前，先看 `git diff`，`.git/hooks` 不在 diff 裡，要另外看。
- 網路允許的主機和雲端一樣，加上 `github.com`、`api.github.com` 和 agent 自己的服務。查診斷紀錄的 token 用 `sbx secret set-custom` 給，見 [agents/diagnostics.md](agents/diagnostics.md)。
- SSH agent 預設會轉進 sandbox，裡面的程式能用它簽章和登入。GitHub 改用只有這個 repo 的 fine-grained token，並關掉轉送：`sbx settings set ssh.agentForwardingEnabled false`，再跑 `sbx daemon restart`。
- 1Password CLI、`wrangler login` 和擁有者自己的 `gh` 登入留在主機，不放進 sandbox。

直接在電腦上跑 agent 時（包括 Remote Control），它讀得到那個使用者讀得到的一切，包括 wrangler 和 `gh` 的登入。只在需要主機才做得到的事時用，做完就結束。

### 檢查和移除一個環境

每季看一次，用不到的就移除。雲端環境：

1. 在 [claude.ai/code](https://claude.ai/code) 的環境選單打開它，看 Network access、Network secrets 和 Environment variables。
2. 有排程或專案還在用它，先改用別的環境。
3. 刪掉裡面的 Network secrets，再選 Archive environment。封存之後，secret 可能還留著，所以要先刪。
4. 到發 token 的地方撤銷那把 token，例如 Cloudflare 的 [My Profile → API Tokens](https://dash.cloudflare.com/profile/api-tokens)。只從環境拿掉，token 還是有效。

電腦上的環境，包括 Remote Control：

1. 結束 Remote Control 和正在跑的 agent。
2. 看家目錄裡留著哪些登入：`gh auth status`、`pnpm exec wrangler whoami`、`~/.ssh`、`~/.claude`，還有 shell 設定檔裡 export 的 token。
3. 不再用這台電腦開發：`gh auth logout`、`pnpm exec wrangler logout`、`claude auth logout`，刪掉 repo 和 sandbox（`sbx rm`）。用 `sbx secret set-custom` 存的 token 在主機上，不會跟著 sandbox 刪掉，用 `sbx secret ls` 看，再用 `sbx secret rm` 刪。
4. 撤銷只給這台電腦用的 token 和 SSH key（GitHub 的 [SSH keys](https://github.com/settings/keys)、Cloudflare 的 [API Tokens](https://dash.cloudflare.com/profile/api-tokens)）。

## 救回資料

先找到你的情況，照步驟做。前三種在 2026-12-31 用測試用的伺服器（`wrangler dev`）演練過，筆記庫有 300 篇筆記、5 個附件和 3 個任務；標「只看過文件」的步驟沒有實際做過。

出事時先做兩件事：

1. **先擋住還在破壞的東西**：在 `https://kushi.yurenju.me/account` 撤銷那個用戶端的授權或整合金鑰。不知道是哪一個，就看 app 的「活動紀錄」是誰改的。
2. **記下出事的時間**，包括時區。下面的還原都要指定一個出事之前的時間，而且大多只能回到 30 天內。

### 現在救得回什麼

| 東西                         | 能回到多久以前                                                                                      | 救不回什麼                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 刪除的筆記庫                 | 刪除後 30 天，用 app 還原（情況一）                                                                 | 超過 30 天的，伺服器每天的清理會永久刪除                                          |
| 垃圾桶                       | 刪除後 30 天                                                                                        | 空的目錄；覆蓋掉的內容（看歷史版本）                                              |
| 筆記的歷史版本               | 檔案還在就沒有期限；刪除後 30 天，和垃圾桶一起                                                      | 同一個裝置或用戶端在 10 分鐘內連續寫的，只留最後的內容                            |
| 附件、Canvas、任務的歷史版本 | 30 天                                                                                               | Canvas 一小時內、任務一天內的多次修改只留一版。單一任務的變更記在任務自己的紀錄裡 |
| Durable Object 的資料庫匯出  | [30 天內任何時間](https://developers.cloudflare.com/durable-objects/observability/export-database/) | 附件的內容（在 R2）；刪掉 Worker 或 Durable Object 的類別之後，不能假設還匯得出來 |
| R2 的附件                    | 沒有備份。刪除後 30 天在垃圾桶，之後沒有任何筆記庫用到再過 30 天，Kushi 就真的刪掉                  | 直接從 Cloudflare 刪掉的檔案或 bucket                                             |
| KV 的授權                    | 沒有備份                                                                                            | 全部。遺失後每個 app 和 MCP client 重新登入一次就好，不影響筆記                   |
| 本機副本（Local Copy）       | 只有現在的樣子，刪除和修改也會同步過去                                                              | 出事前的內容，除非那台電腦當時沒有打開 Kushi，或另外有備份（例如 Time Machine）   |
| 救回碼                       | 隨時，只要進得去 Cloudflare 帳號                                                                    | 帳號的資料庫（`AccountObject`）本身不見時沒有用，見情況二                         |

**建議**：救不回來的幾項，原因都是資料只放在 Cloudflare 一個地方，所以在 Cloudflare 以外留一份就能補上大部分。

- **最值得做**：用一台電腦打開本機副本，再用那台電腦的備份（例如 Time Machine）留住舊版本。只有本機副本不夠，因為刪除也會同步過去。這同時補上 R2 的附件、超過 30 天的內容，和 Cloudflare 帳號進不去的情況。
- **R2 的附件**：可以再加 [bucket lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/)，讓檔案在一段時間內不能刪除或覆蓋。**期限最多設 30 天**：清理只刪 30 天以上沒有人用的附件，更長或無限期的鎖會擋住它，刪掉的東西就不會消失，診斷紀錄會一直是 `deleteFailed`。上傳前 Kushi 也先看有沒有同樣的內容，所以平常用不受影響（只看過程式和文件）。它擋的是誤刪；拿到整個 Cloudflare 帳號的人可以先拿掉這個規則。
- **KV 的授權和帳號的資料庫**：不用備份，重新登入、重新註冊就好。

### 情況一：筆記或目錄被刪、被改壞

演練：讓一個 MCP client 改壞 95 篇、刪掉 245 個檔案（刪掉的有些先被改壞），再用同樣的工具全部救回。工具執行不到 10 秒，還原後每個檔案的內容都跟原本相同。

只有幾個檔案時，直接在 app 裡救：

- **刪掉的**：剛刪掉時通知有「復原」。之後打開筆記庫選單的「垃圾桶」，看過內容再按「還原」，也可以一次選好幾個。
- **改壞的筆記**：打開那篇筆記，按 ⋯ →「修改紀錄」，選出事之前的那一次，看過再按「還原成這一版」。不知道改了哪幾篇時看「活動紀錄」，每一筆「改了」都有「修改紀錄」。還原錯了，按通知的「復原」，或從修改紀錄再換回來。
- Canvas、任務和附件的歷史版本在 app 裡還看不到。

一次壞掉很多個時，一個一個按太慢，請接了 Kushi MCP、可以讀寫的 agent 做：

1. 撤銷做壞事的那個用戶端（見上面）。用**另一個**用戶端救，不要讓原本那個繼續。
2. 刪掉的：請 agent 用 `list_trash` 列出出事時間之後刪除的檔案，先給你看數量和路徑，再用 `restore_from_trash` 逐一放回。原本的路徑已經有新檔案時會拒絕，先把新的搬開。
3. 改壞的：請 agent 對出事時間之後改過的筆記用 `note_history` 找出事前最後一個版本，用 `read_note_version` 確認內容，再用 `restore_note_version` 放回。先放回刪掉的，再做這一步，因為被刪的筆記可能也先被改壞過。
4. 被搬走或改名的：看「活動紀錄」，用 `move` 搬回去，連結會跟著改。
5. 確認：請 agent 再列一次垃圾桶和數量，自己打開幾篇看。

可以直接貼給 agent 的話：「筆記庫〈名稱〉在〈時間〉之後被誤刪和改壞。先只用唯讀的工具列出受影響的檔案給我看，我同意之後再放回出事前的版本。」

刪除超過 30 天的筆記已經離開垃圾桶，歷史版本也一起刪掉了，在 Kushi 裡救不回來。再往後 30 天內，情況二的資料庫匯出還能拿到它離開垃圾桶之前的樣子；它用到的圖片這段時間通常也還在 R2，除非圖片比筆記更早就沒有人用。

### 整個筆記庫被刪除

刪除要在 app 裡輸入筆記庫的名稱，MCP client 和整合金鑰都做不到。30 天內：

1. 打開筆記庫清單，按伺服器那一組下面的「最近刪除的筆記庫」，在那一列按「還原」。筆記、歷史版本、垃圾桶、任務和設定都和刪除時一樣，原本的整合金鑰和 MCP client 也能再用。名稱已經有別的筆記庫在用時，會變成「〈名稱〉 2」。
2. 不是你刪的：當時打開著那個筆記庫的裝置會寫是什麼時候、在哪個裝置刪除的。在 `https://kushi.yurenju.me/account` 撤銷那個 app 的授權，再做情況四。
3. 同步到電腦上的目錄不會自己恢復同步。還原後，在那一列的「⋯」→「離線存取…」再選一次同一個目錄。

超過 30 天、清理已經跑過的還原不了。有同步到電腦上的目錄的話，檔案都還在那裡，照情況二的第 4 步放進新的筆記庫。

### 情況二：整個筆記庫的資料壞掉或不見

做法是把出事前的資料庫匯出來、寫成一個目錄，再放進新的筆記庫。

演練：從本機的資料庫檔案開始，寫出檔案 6 秒，上傳到新筆記庫 10 秒，321 個檔案和目錄的內容全部相同，只多了 Kushi 自己寫的 `.kushi/ignore`。第 2 步從 Cloudflare 匯出只看過文件，本機沒有這個功能。

1. 找出筆記庫的 ID：請接了 MCP 的 agent 用 `list_vaults`。伺服器連這個都答不出來時，用 Cloudflare dashboard 的 Durable Objects 找 `VaultObject` 底下的物件，下一步把 `--name` 換成 `--id`。
2. 匯出出事前的資料庫（只看過文件）。`cf` 是 Cloudflare 的指令，要能編輯這個 Worker 的權限，先用 `pnpm dlx cf auth login` 登入。這個 repo 是公開的，所以資料庫和寫出的檔案都放在 repo 外面，先建立 `../kushi-recovery` 目錄：

   ```bash
   pnpm dlx cf durable-objects export --worker kushi --class VaultObject \
     --name <筆記庫 ID> --timestamp 2026-12-31T08:00:00+08:00 --output ../kushi-recovery/vault.sqlite
   ```

   回 409 表示那個時間點還沒準備好，過一下再試。印出 incomplete 就換一個時間點。

3. 在這個 repo 寫出檔案（要 Node 24，先跑過 `pnpm install`）。目錄要是新的，附件會用 `wrangler` 從 R2 抓（先 `pnpm exec wrangler login`）：

   ```bash
   node scripts/recovery/cli.ts ../kushi-recovery/vault.sqlite ../kushi-recovery/vault
   ```

   最後會列出沒寫出來的檔案（`Not written`）和原因；沒有列就是全部都有。這台電腦放不下的檔名（例如 Windows 的 `:`，或只有大小寫不同的兩個檔案）也會列在這裡，換一台 Linux 跑就寫得出來。先打開幾個檔案，看內容是不是出事前的。

4. 在 Kushi 建立一個新的筆記庫，切換到筆記庫清單，按它的「⋯」→「離線存取…」→「同步到電腦上的目錄」，選 `../kushi-recovery/vault`，再按「上傳並同步」。要用支援選目錄的瀏覽器（Chrome 或 Edge）。
5. 確認數量和內容之後，再把裝置、MCP client 和整合金鑰換到新的筆記庫。

新的筆記庫沒有原本的歷史版本、垃圾桶、活動紀錄和發布用的 GitHub 金鑰，發布要重新設定。壞掉的那個先留著，不要刪：刪除 30 天後清理會把它的資料庫清空。

想在原地還原、連歷史版本都留著，要用 Durable Object 的 [point-in-time recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)。它只能從 Worker 的程式呼叫，Kushi 沒有做這個功能，要另外寫程式並部署（只看過文件）。

帳號的資料庫（`AccountObject`，物件名稱是 `accounts`）不見時，筆記庫的資料還在，但伺服器不知道有哪些筆記庫，救回碼也沒有帳號可以用。這時用 `SETUP_CODE` 重新建立擁有者（步驟同 [deploy.md](deploy.md) 的「CI 的第一次設定」），再對每個筆記庫做上面的步驟（沒有演練）。

### 情況三：passkey 全部遺失

演練：寫入救回碼之後，打開網址、註冊新的 passkey 到進入帳號頁不到 1 秒；筆記庫和授權都在；同一個碼第二次用會被拒絕。寫入碼的 `wrangler secret put` 沒有在演練中做，本機是用設定檔給的。

1. 在有這個 repo 的電腦上，先跑 `pnpm install` 和 `pnpm exec wrangler login`（登入 Kushi 的 Cloudflare 帳號）。產生一個碼，再寫進 Worker，問 secret 的值時貼上那個碼：

   ```bash
   node scripts/setup-cloudflare/cli.ts code
   pnpm exec wrangler secret put RECOVERY_CODE
   ```

2. 打開 `https://kushi.yurenju.me/setup#<碼>`，註冊新的 passkey。原本登入的瀏覽器這時會全部登出。
3. 在帳號頁再加第二把 passkey，放在另一個裝置或密碼管理員，並撤銷不見的那些。
4. 刪掉碼：`pnpm exec wrangler secret delete RECOVERY_CODE`。
5. passkey 是被別人拿走，不只是遺失時，接著做情況四。

### 情況四：token 或金鑰外洩

**順序是從權力大的開始**：Cloudflare 和 GitHub 帳號可以重新做出其他所有的金鑰，先撤銷小的沒有用。只外洩其中一個時，從那一列開始往下看。每一列都先建立新的、換上去，再撤銷舊的；確定有人正在用時，直接撤銷。

| 順序 | 外洩的東西                                    | 撤銷                                                                                                                                                                                                                                                                                                       | 怎麼確認沒有別的存取                                                                                                           |
| ---- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Cloudflare 帳號                               | 改密碼、換 2FA、登出其他 session                                                                                                                                                                                                                                                                           | [Audit Logs](https://dash.cloudflare.com/?to=/:account/audit-log) 和成員名單；Worker 的 Deployments 都對得上 `main` 的 commit  |
| 2    | GitHub 帳號、token、SSH key                   | 改密碼、換 2FA；撤銷 [sessions](https://github.com/settings/sessions)、[token](https://github.com/settings/tokens)、[SSH key](https://github.com/settings/keys) 和 [授權的 app](https://github.com/settings/applications)                                                                                  | [Security log](https://github.com/settings/security-log)；`main` 最近的 commit 和 workflow 的改動都認得；`pnpm security:check` |
| 3    | Cloudflare 的 API token（部署、檢查、查 log） | 部署用的在[帳號的 API Tokens](https://dash.cloudflare.com/?to=/:account/api-tokens)，檢查和查 log 用的在 [My Profile](https://dash.cloudflare.com/profile/api-tokens)：建一把新的，放進 GitHub `production` 的 secret、1Password 或雲端環境，再刪掉舊的。有人正在用就直接按 Roll，舊的值馬上失效，再放新的 | Audit Logs 裡這個 token 做過的事；部署用的那一把外洩時，也看 Worker 的 Deployments                                             |
| 4    | `SETUP_CODE`、`RECOVERY_CODE`                 | `pnpm exec wrangler secret delete <名稱>`                                                                                                                                                                                                                                                                  | 帳號頁沒有不認得的 passkey                                                                                                     |
| 5    | passkey，或登入中的瀏覽器                     | 在帳號頁加新的，再撤銷舊的，用舊的那把登入的瀏覽器會一起登出，包括現在這個，再用新的登入。passkey 沒有外洩時，按「登出其他所有瀏覽器」；現在這個瀏覽器的 cookie 也可能外洩時，再按「登出」                                                                                                                 | 帳號頁的 passkey、授權和整合金鑰都認得。登出之後再看一次                                                                       |
| 6    | app 或 MCP client 的 token                    | 在帳號頁撤銷那個授權，即時連線也會跟著中斷                                                                                                                                                                                                                                                                 | 帳號頁每個授權的上次使用時間；app 的「活動紀錄」                                                                               |
| 7    | 整合金鑰                                      | 在帳號頁撤銷                                                                                                                                                                                                                                                                                               | 同上                                                                                                                           |
| 8    | 發布用的 GitHub 金鑰                          | 在 GitHub 撤銷，再到 Kushi 的「設定」換新的                                                                                                                                                                                                                                                                | 發布目標的 repo 最近的 commit 都認得                                                                                           |
| 9    | Google 的 client secret 或行事曆的授權        | 在 Google Cloud 換 secret，並用 `scripts/setup-cloudflare.sh google-calendar` 寫入；授權在 [Google 帳號](https://myaccount.google.com/connections) 移除，再重新連結                                                                                                                                        | 只有讀取的權限，沒有東西會被改                                                                                                 |

全部換完之後，跑一次 `pnpm security:check` 和「手動清單」，再看「活動紀錄」有沒有不是你做的修改；有的話做情況一。

### 情況五：Cloudflare 或 GitHub 帳號進不去

這一節只看過文件。兩邊都可能要等好幾天，或完全救不回來，所以平常就把 2FA 的 recovery codes 存兩份：一份在 1Password，一份在 1Password 以外，例如印出來。

**Cloudflare**（[Account recovery](https://developers.cloudflare.com/fundamentals/user-profiles/account-recovery)）：

1. 用別的 2FA 方式，或 recovery code。
2. 都沒有時，在登入頁選「Try recovery」。可以用以前登入過的裝置和瀏覽器、最近一次付款的金額和卡號末四碼，或帳號裡還在用的網域證明是你。都要收得到登入用的 email。
3. 這段期間 Kushi 照常運作，但不能部署、不能寫救回碼。先確認至少有一個裝置登入著 Kushi，並把筆記庫同步到電腦上的目錄，當作備份。
4. 真的救不回來：用那個目錄，在新的 Cloudflare 帳號重新架一台（[deploy.md](deploy.md)），再照情況二的第 4 步放進去。會失去歷史版本、垃圾桶和所有授權。

**GitHub**（[Recovering your account](https://docs.github.com/en/authentication/securing-your-account-with-two-factor-authentication-2fa/recovering-your-account-if-you-lose-your-2fa-credentials)）：

1. 用 recovery code、passkey 或 security key。
2. 都沒有時，用密碼、信箱收到的代碼，加上登入過的裝置、SSH key 或 token 申請，GitHub 幾天內回覆。
3. 這些都沒有，GitHub 就不會恢復帳號。
4. Kushi 和筆記不受影響，只是不能從 CI 部署。急著部署時，在有這個 repo 的電腦上用 `pnpm exec wrangler deploy`（要先 build）。程式碼在每一份 clone 裡都有，可以推到新的 repo，再重做 [deploy.md](deploy.md) 的「CI 的第一次設定」。
