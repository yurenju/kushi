# 實作一份 spec

用 `build-spec` skill 實作一份 spec 時，這個 repo 另外要遵守的規則。用其他 skill（例如 `implement-spec`）或直接口頭要求時也一樣。流程本身照 skill；跟 skill 不同的地方以這份為準。

## 誰來寫 ticket

動手前先估大小，參考大小相近、已經合併的 spec PR：

- **小**（5 個 ticket 以內，而且預估增加 4,000 行以內，含測試）：主 agent 自己依序寫完。例如 #321、#335。
- **大**（超過其中一項）：每個 ticket 派一個新的 subagent，規則見最後的「派 subagent 寫 ticket」。例如 #399、#439，增加的行數都超過一萬行，全部由一個 agent 做，內容會多到裝不下或漏掉細節。

## 認領

- 動手之前（探索、開整合分支之前），先把 spec 和它所有還開著的 ticket 都 assign 給自己；有任何一個已經 assign 給別人，就全部先不認領，問使用者。步驟見 [issue-tracker.md](issue-tracker.md) 的「Claiming an issue before implementing it」。

## 分支與 PR

- 一份 spec 一個 PR，從整合分支（integration branch）到 `main`。主 agent 自己寫的 ticket 直接 commit 在整合分支上，commit 訊息寫上 ticket 編號。ticket 不各自開 PR。
- 第一個 ticket 做完、檢查通過後，就 push 整合分支並開 draft PR。CI 只在 PR 上跑，而它的 `firefox` job 是第一次在 Firefox 上跑整套測試；最後的 review 之前先看它的結果。

## 檢查

- 每改完一輪就跑 `pnpm check:static`（型別、格式、lint，約十秒），再跑測試。
- 做 ticket 的過程中跑 `pnpm check:fast`，加上自己改到、或行為受影響的瀏覽器測試檔。
- 完整的 `pnpm check` 整份 spec 只在本機跑一次：第一個 ticket 做完、第一次 push 之前，由主 agent 在整合分支上跑。紅了就修，只重跑失敗的測試。
- 之後每個 ticket 做完（或合併後）、修完 review、合併 `main`，都只跑 `pnpm check:fast` 和受影響的瀏覽器測試檔，然後 push，由 CI 跑完整的檢查。等 CI 的時候接著做下一件事；CI 紅了，先修好再 push 別的。新的 push 會取消還在跑的 CI，所以盡量等上一次有結果再 push。
- PR 跟 `main` 有衝突時 CI 不會跑，要先解掉。最新的 commit 在 CI 全部通過，整份 spec 才算做完。
- 每次 push 之前，自己新增或改過的瀏覽器測試檔也要在 Firefox 上跑一次（指令見 [testing.md](testing.md) 的「Chromium 與 Firefox」），整套 Firefox 測試留給 CI。游標和按鍵的行為在兩個瀏覽器上常常不同，等 CI 才發現要多花半小時以上。
- 直接跑 `pnpm check`，不要接 `| tail`。它本來就只印失敗的部分，接了 pipe 會蓋掉 exit code，曾經因此把沒通過的分支推上去。
- 會寫檔案的測試失敗時，先跑 `df -h /` 再判斷是不是不穩（flaky）：磁碟滿了看起來一樣。

## Review

- ticket 動到同步、刪除或改名時，做完馬上對照 spec review，通過了才做依賴它的 ticket。這些地方出錯可能弄丟內容。
- 對照程式規範的 review 只在全部完成後做一次。
- 最後的 review 找到的問題，一次修完。
- review 的 subagent 只讀程式碼，不跑完整的 `pnpm check`。

## UI ticket

- 截圖跟設計稿比對。
- spec 和 ticket 都沒有附連結時，先到使用者的 Design canvas 裡找；找不到就問使用者。

## 效能量測

- spec 或 ticket 要求時才量。量測時機器不能有其他工作，其他 agent 都得等。
- 好幾個 ticket 都要量時，等它們都做完後，最後一起量一次。

## 派 subagent 寫 ticket

- 派第一個 ticket 之前，先排好順序：列出每個 ticket 依賴誰、大概會改哪些檔案。之後每做完一個，照實際改到的檔案再看一次。
- 沒有相依，重疊的檔案也少（沒有共用，或至少一邊在共用的檔案裡只改幾行到幾十行）的兩個 ticket，就同時做，最多兩個。兩邊都會大改同一個檔案時（例如 Canvas 的 `canvas-pane.tsx`），一次做一個，因為同時做省下的時間會花在解衝突上。
- 同時做的兩個大小差很多時，把接下來也能做的小 ticket 接在短的那個後面，交給同一個 subagent 依序做，每個 ticket 仍各自 commit。同一批派出的 subagent 要全部回來，主 agent 才會繼續，先做完的那個就空等。
- 每個 subagent 用自己的 worktree 和分支，分支合進整合分支，不直接合進 `main`。合併由主 agent 做（`git merge --no-ff`），有衝突也由它解。
- brief 裡寫明 ticket 已經由主 agent 認領，並附上前面 ticket 做過、會影響它的決定。UI ticket 要把設計稿一起交給它。
- brief 裡也寫明：確認紅燈時用 `KUSHI_EXPECT_RED=1`（見 [testing.md](testing.md) 開頭）。
- subagent 不跑完整的 `pnpm check`，只跑 `pnpm check:fast`、受影響的瀏覽器測試檔，以及自己新增或改過的測試檔的 Firefox 版。同時跑好幾份完整的瀏覽器測試會讓機器過載，對負載敏感的測試就會紅。
- ticket 的分支合併後，就移除它的 worktree，不要留到最後，免得佔滿磁碟。
- 最後的 review 找到的問題，由主 agent 確認後，交給一個新的 subagent 一次修完。
