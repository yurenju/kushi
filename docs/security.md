# 安全設定

這份文件寫擁有者自己的 Kushi（`kushi.yurenju.me` 和這個 repo）在 GitHub、Cloudflare 和開發環境上**應該**是什麼設定、怎麼檢查，以及出事時怎麼救回來。做法的由來見 spec [#761](https://github.com/yurenju/kushi/issues/761)。

這個 repo 是公開的，所以這裡只寫預期的樣子。檢查的結果、還沒修好的嚴重漏洞、實際有哪些環境和金鑰，都不寫進 repo、issue、PR 或 CI 的 log。

## GitHub

### `main` 的規則

`main` 一律走 PR，CI 通過才能合併，擁有者也一樣。用一份沒有人能略過的 ruleset 設定（Settings → Rules → Rulesets）：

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
- 只允許擁有者更新 `main` 的規則（Restrict updates）要放在另一份 ruleset，擁有者在那份的 bypass list 上。放在同一份的話，擁有者不在 bypass list 上就合併不了，在上面又能連 CI 一起略過。
- 這擋不住「誰按下合併」：能用擁有者帳號操作 GitHub 的 agent，也能合併 CI 通過的 PR。不合併是靠 `CLAUDE.md` 的規則。

### 其他設定

- **Actions**（Settings → Actions → General）：勾「Require actions to be pinned to a full-length commit SHA」；Workflow permissions 選 Read repository contents，不勾「Allow GitHub Actions to create and approve pull requests」。
- **Environment**：只有 `production`，只給 `main` 用，部署的 secret 只放在這裡，見 [deploy.md](deploy.md) 的「GitHub environments」。
- **Advanced Security**（Settings → Advanced Security）：打開 Dependabot alerts、Dependabot security updates、Secret scanning 和 Push protection。Dependabot version updates 不開 npm，避免大量 PR；`.github/dependabot.yml` 只更新 GitHub Actions。
- 沒有其他協作者、deploy key 和 webhook。

### 套件和 action

- workflow 裡的 action 都寫完整的 commit SHA，後面用註解寫版本，因為版本標籤可以被改指到別的程式。`scripts/workflows.test.ts` 會檢查。Dependabot 每個月開一個 PR 更新。
- PR 改到 `pnpm-lock.yaml` 時，`audit.yml` 檢查已知漏洞：正式版用到的套件有 high 以上就失敗，開發工具的只列出來。它不是合併的條件，因為新公布的漏洞不該擋住無關的 PR。平常的通知由 Dependabot 負責。
- 套件要的版本有漏洞、又還沒更新時，在 `pnpm-workspace.yaml` 的 `overrides` 指定修好的版本，並在註解寫什麼時候可以拿掉。

## 檢查設定

`pnpm security:check` 讀 GitHub、Cloudflare 和正式版的回應，和 `scripts/security/expected.ts` 的預期值比對，只印出不同的地方。它只讀取，不印出 token 或 secret 的值。

- `DIFFERENT`：和預期不同，下面寫預期和實際的值。
- `NOT READ`：讀不到，下面寫原因。讀不到不算通過。
- 有任何一項不同或讀不到，指令就以 1 結束。

**什麼時候跑**：每季一次，還有改過部署、金鑰、GitHub 或 Cloudflare 的設定之後。跑完順便看一次下面的手動清單。設定是刻意改的，就改 `expected.ts` 和這份文件。

**誰跑**：擁有者，在自己電腦的終端機。不要在 agent 的終端機跑，也不要把輸出貼到 issue 或 PR。1Password 核准的是[那個終端機能用整個帳號](https://www.1password.dev/cli/app-integration-security)，不只這一把 token，閒置 10 分鐘才失效。

### 第一次設定

1. 裝好 [`gh`](https://cli.github.com) 並登入（`gh auth login`）。
2. 裝好 [1Password CLI](https://www.1password.dev/cli/get-started)，在 1Password app 的 Settings → Developer 打開「Integrate with 1Password CLI」。
3. 在 Cloudflare 的 [My Profile → API Tokens](https://dash.cloudflare.com/profile/api-tokens) 建一把 custom token，加下面的權限，全部選唯讀。Account Resources 只選 Kushi 的帳號，設一年後到期。

   | 權限                                 | 用來讀什麼                                      |
   | ------------------------------------ | ----------------------------------------------- |
   | Account：Workers，Metadata Read-Only | Worker 的網域、workers.dev 和 secret 的名稱     |
   | Account：Workers R2 Storage，Read    | bucket 有沒有公開                               |
   | Account：Account API Tokens，Read    | 帳號的 token（CI 部署用的那一把）的權限和到期日 |
   | User：API Tokens，Read               | 自己的 token 的權限和到期日                     |

   R2 的 Read 也讀得到附件的內容，Cloudflare 沒有更小的權限。所以這把 token 只放在 1Password，不給 agent。

4. 把 token 存進 1Password，再把 `scripts/security/op.env.example` 複製成 repo 根目錄的 `.env.security`，填上 secret reference 和帳號 ID。這個檔案不會進 git，裡面也沒有秘密。

### 執行

Windows、macOS 和 Linux 都一樣：

```bash
op run --env-file=.env.security -- pnpm security:check
```

`op run` 只在這個指令執行期間把 token 放進環境變數，不寫進檔案。

權限的名稱是照 Cloudflare 的文件寫的。第一次跑時如果只有名稱不同，改 `expected.ts`。

### Cloudflare 預期的設定

- Worker 只有 `wrangler.jsonc` 裡 `routes` 的網域，沒有 workers.dev 和 preview 網址。
- Worker 的 secret 只有 `GOOGLE_CLIENT_ID` 和 `GOOGLE_CLIENT_SECRET`。註冊碼（`SETUP_CODE`、`RECOVERY_CODE`）用完就刪掉：還沒用過的 `RECOVERY_CODE` 留著，拿到它的人就進得去。
- 附件的 R2 bucket 沒有公開網址。
- 每把 API token 都有到期日。能改動 Kushi 的只有 CI 部署用的「kushi GitHub Actions」，它的權限見 [deploy.md](deploy.md)。
- 正式版的 `http://` 會轉到 `https://`，app 和伺服器的頁面都有各自的 CSP。

### 手動清單

指令讀不到的，每季看一次：

- [ ] **GitHub 的登入**（[Password and authentication](https://github.com/settings/security)）：開了兩步驟驗證，用 passkey 或驗證器，不用簡訊。recovery codes 收在 1Password。
- [ ] **GitHub 授權過的 app**（[Authorized OAuth Apps](https://github.com/settings/applications)、[Installed GitHub Apps](https://github.com/settings/installations)）：都認得，都還在用。GitHub App 只選需要的 repo，不是 All repositories。
- [ ] **GitHub 的 token 和 SSH key**（[Tokens](https://github.com/settings/tokens)、[Fine-grained tokens](https://github.com/settings/personal-access-tokens)、[SSH keys](https://github.com/settings/keys)）：都認得，都有到期日。發布用的那一把只有 blog 的 repo、只有 Contents。
- [ ] **Cloudflare 的登入**（[Authentication](https://dash.cloudflare.com/profile/authentication)）：開了兩步驟驗證，備用碼收在 1Password。
- [ ] **Cloudflare 的成員**（dashboard → Manage Account → Members）：只有自己。
- [ ] **網域**：`yurenju.me` 的註冊商有兩步驟驗證，自動續約開著。網域被拿走，passkey 和登入就跟著不見。
- [ ] **信箱**：GitHub 和 Cloudflare 用的信箱有兩步驟驗證，因為重設密碼靠它。
- [ ] **Kushi 的帳號頁**（[/account](https://kushi.yurenju.me/account)）：至少兩把 passkey，放在不同的地方；已授權的 app 和整合金鑰都認得，不用的撤銷。
- [ ] **claude.ai 的連接器**（[Connectors](https://claude.ai/customize/connectors)）：見下面「開發環境」。

## 開發環境

開發大多由 agent 進行。agent 可能讀到惡意的網頁、issue 或套件，被誘導去做別的事，所以它拿得到的東西只留開發 Kushi 需要的。

### 雲端

Kushi 用自己的[雲端環境](https://code.claude.com/docs/en/cloud-environments)，不和其他專案共用，因為環境裡的 token 給用那個環境的每一個 session 用。

| 設定                   | 值                                                                         | 為什麼                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Network access         | Limited                                                                    | 只連得到列出來的主機                                                                                                  |
| Allow package managers | 不勾                                                                       | 預設的清單有 `*.amazonaws.com`、`storage.googleapis.com` 這種誰都能放資料的主機，資料可以從那裡流出去                 |
| Allowed domains        | `registry.npmjs.org`                                                       | `pnpm install`、Corepack 下載 pnpm、`pnpm audit`                                                                      |
|                        | `cdn.playwright.dev`、`playwright.download.prss.microsoft.com`             | 瀏覽器測試用的 Chromium 和 Firefox                                                                                    |
|                        | `kushi.yurenju.me`                                                         | `pnpm diagnostics` 讀 source map，把 stack 換回原始碼。攻擊測試只在本機跑，不對它做                                   |
| Network secrets        | host `api.cloudflare.com`，只有 Workers Observability Read 的 token        | 查診斷紀錄，見 [agents/diagnostics.md](agents/diagnostics.md)。token 留在 session 外面，agent 讀不到值                |
| Environment variables  | `CLOUDFLARE_ACCOUNT_ID`、`KUSHI_LOGS_TOKEN=network-secret`                 | 查診斷紀錄。第一個不是秘密，第二個是佔位值。每個 session 都讀得到環境變數，真的 token 不要放這裡                      |
|                        | `PLAYWRIGHT_BROWSERS_PATH=/tmp/pw`                                         | 容器裝好的 Chromium 不是 repo 要的版本                                                                                |
| Setup script           | `/opt/node24/bin/corepack enable --install-directory /opt/node24/bin pnpm` | repo 要 Node 24，pnpm 的版本由 `package.json` 決定。瀏覽器的版本跟著 repo 變，所以不在這裡裝，照 `CLAUDE.md` 的步驟裝 |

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
4. 到發 token 的地方撤銷那把 token，例如 Cloudflare 的 API Tokens。只從環境拿掉，token 還是有效。

電腦上的環境，包括 Remote Control：

1. 結束 Remote Control 和正在跑的 agent。
2. 看家目錄裡留著哪些登入：`gh auth status`、`pnpm exec wrangler whoami`、`~/.ssh`、`~/.claude`，還有 shell 設定檔裡 export 的 token。
3. 不再用這台電腦開發：`gh auth logout`、`pnpm exec wrangler logout`、`claude auth logout`，刪掉 repo 和 sandbox（`sbx rm`）。
4. 撤銷只給這台電腦用的 token 和 SSH key（GitHub 的 [SSH keys](https://github.com/settings/keys)、Cloudflare 的 API Tokens）。
