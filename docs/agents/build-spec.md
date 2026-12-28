# 實作一份 spec

用 `build-spec` skill 實作一份 spec 時，這個 repo 另外要遵守的規則。用其他 skill（例如 `implement-spec`）或直接口頭要求時也一樣。流程本身照 skill；跟 skill 不同的地方以這份為準。

## 一個 PR 還是 stacked PR

spec 有寫「交付方式」就照它。沒寫的話，參考大小相近、已經合併的 spec PR 估計增加的行數（含測試）：

- **小**（4,000 行以內）：主 agent 自己依序寫完，一份 spec 一個 PR。例如 #321、#335。
- **大**（超過 4,000 行）：每個 ticket 一個 PR，疊成 stacked PR，做法照 skill 的「大的 spec：stacked PR」，這個 repo 另外的規則見下面的「stacked PR」。例如 #399、#439 那種超過一萬行的，現在會這樣拆，擁有者才能早點試到前面的成果。

## 認領

- 動手之前（探索、開整合分支之前），先把 spec 和它所有還開著的 ticket 都 assign 給自己；有任何一個已經 assign 給別人，就全部先不認領，問使用者。步驟見 [issue-tracker.md](issue-tracker.md) 的「Claiming an issue before implementing it」。

## 分支與 PR

- **小的 spec**：一個 PR，從整合分支（integration branch）到 `main`。ticket 直接 commit 在整合分支上，commit 訊息寫上 ticket 編號，不各自開 PR。第一個 ticket 做完、檢查通過後，就 push 並開 draft PR。
- **大的 spec**：一個 ticket 一條分支、一個 PR，base 是下面那一層的分支。每一層做完、檢查通過後，就 push 並開 draft PR，CI 和 review 都過了再改成可以 review。
- CI 只在 PR 上跑，而它的 `firefox` job 是第一次在 Firefox 上跑整套測試；最後的 review 之前先看它的結果。`check` 不限制 PR 的 base，所以 stack 裡的每一層都會跑。

## stacked PR

- 同一時間只有一個 agent 在 stack 上寫新的一層。能開新的 session 時一個 ticket 一個 session，不能的話派 subagent（見最後一節）。
- 不要把 `main` merge 進 stack 的分支。跟 `main` 有衝突時，照 skill 把整個 stack rebase。
- rebase 會改掉 commit 的 hash。某一層移動了效能的錨點（`scripts/perf/anchor.txt`，見 [testing.md](testing.md) 的「移動錨點」）時，rebase 之後要改成新的 hash，不然它會指到不在 `main` 歷史裡的 commit。

## 檢查

- 每改完一輪就跑 `pnpm check:static`（型別、格式、lint，約十秒），再跑測試。
- 做 ticket 的過程中跑 `pnpm check:fast`，加上自己改到、或行為受影響的瀏覽器測試檔。
- 完整的 `pnpm check` 每個 PR 只在本機跑一次，在第一次 push 之前：小的 spec 是第一個 ticket 做完時，stack 是每一層各一次。紅了就修，只重跑失敗的測試。
- 之後每次修改（小的 spec 做完下一個 ticket、修完 review、合併 `main`，或 stack rebase 之後），都只跑 `pnpm check:fast` 和受影響的瀏覽器測試檔，然後 push，由 CI 跑完整的檢查。等 CI 的時候接著做下一件事；CI 紅了，先修好再 push 別的。新的 push 會取消還在跑的 CI，所以盡量等上一次有結果再 push。
- PR 跟 `main` 有衝突時 CI 不會跑，要先解掉。每個 PR 最新的 commit 都在 CI 全部通過，整份 spec 才算做完。
- 每次 push 之前，自己新增或改過的瀏覽器測試檔也要在 Firefox 上跑一次（指令見 [testing.md](testing.md) 的「Chromium 與 Firefox」），整套 Firefox 測試留給 CI。游標和按鍵的行為在兩個瀏覽器上常常不同，等 CI 才發現要多花半小時以上。
- 直接跑 `pnpm check`，不要接 `| tail`。它本來就只印失敗的部分，接了 pipe 會蓋掉 exit code，曾經因此把沒通過的分支推上去。
- 會寫檔案的測試失敗時，先跑 `df -h /` 再判斷是不是不穩（flaky）：磁碟滿了看起來一樣。

## Review

- ticket 動到同步、刪除或改名時，做完馬上對照 spec review，通過了才做依賴它的 ticket。這些地方出錯可能弄丟內容。
- 小的 spec，對照程式規範的 review 只在全部完成後做一次。stack 每一層的 PR 從 draft 改成可以 review 之前各做一次，範圍是那一層的 diff；最後一層再對照整份 spec。
- 每次 review 找到的問題，一次修完，stack 要在同一層修好。
- review 的 subagent 只讀程式碼，不跑完整的 `pnpm check`。

## UI ticket

- 截圖跟設計稿比對。
- spec 和 ticket 都沒有附連結時，先到使用者的 Design canvas 裡找；找不到就問使用者。

## 效能量測

- spec 或 ticket 要求時才量。量測時機器不能有其他工作，其他 agent 都得等。
- 好幾個 ticket 都要量時，等它們都做完後，最後一起量一次。

## 派 subagent 寫 ticket

大的 spec 沒辦法一個 ticket 開一個新的 session 時，由主 agent 每個 ticket 派一個新的 subagent，一次一個：

- brief 裡寫明 ticket 已經由主 agent 認領，並附上前面 ticket 做過、會影響它的決定。UI ticket 要把設計稿一起交給它。
- brief 裡也寫明：確認紅燈時用 `KUSHI_EXPECT_RED=1`（見 [testing.md](testing.md) 開頭）。
- subagent 不跑完整的 `pnpm check`，只跑 `pnpm check:fast`、受影響的瀏覽器測試檔，以及自己新增或改過的測試檔的 Firefox 版。完整的檢查、push 和開 PR 由主 agent 做。
- subagent 用自己的 worktree 時，那一層的 PR 開好後就移除，免得佔滿磁碟。
- review 找到的問題，由主 agent 確認後，交給一個新的 subagent 一次修完。
