# 實作一份 spec：這個 repo 的補充

流程照 `build-spec` 技能，這裡只寫這個 repo 才有的規則。

## 檢查

- CI 只在 PR 上跑，而它的 `firefox` job 是第一次在 Firefox 上跑整套測試；最後的 review 之前先看它的結果。`check` 不限制 PR 的 base，所以 stack 裡的每一層都會跑。
- 每改完一輪就跑 `pnpm check:static`（型別、格式、lint，約十秒），再跑測試。
- 做 ticket 的過程中跑 `pnpm check:fast`，加上自己改到、或行為受影響的瀏覽器測試檔。
- 完整的 `pnpm check` 每個 PR 只在本機跑一次，在第一次 push 之前：小的 spec 是第一個 ticket 做完時，stack 是每一層各一次。紅了就修，只重跑失敗的測試。
- 之後每次修改（小的 spec 做完下一個 ticket、修完 review、合併 `main`，或 stack rebase 之後），都只跑 `pnpm check:fast` 和受影響的瀏覽器測試檔，然後 push，由 CI 跑完整的檢查。等 CI 的時候接著做下一件事；CI 紅了，先修好再 push 別的。新的 push 會取消還在跑的 CI，所以盡量等上一次有結果再 push。
- PR 跟 `main` 有衝突時 CI 不會跑，要先解掉。每個 PR 最新的 commit 都在 CI 全部通過，整份 spec 才算做完。
- 每次 push 之前，自己新增或改過的瀏覽器測試檔也要在 Firefox 上跑一次（指令見 [testing.md](testing.md) 的「Chromium 與 Firefox」），整套 Firefox 測試留給 CI。游標和按鍵的行為在兩個瀏覽器上常常不同，等 CI 才發現要多花半小時以上。
- 直接跑 `pnpm check`，不要接 `| tail`。它本來就只印失敗的部分，接了 pipe 會蓋掉 exit code，曾經因此把沒通過的分支推上去。
- 會寫檔案的測試失敗時，先跑 `df -h /` 再判斷是不是不穩（flaky）：磁碟滿了看起來一樣。

## Review

- 技能說動到同步或刪除的 ticket 做完要馬上 review。這個 repo 裡，動到改名的也算，因為出錯一樣可能弄丟內容。
- review 的 subagent 只讀程式碼，不跑完整的 `pnpm check`。

## UI ticket

- spec 和 ticket 都沒有附設計稿的連結時，先到使用者的 Design canvas 裡找；找不到就問使用者。

## 效能量測

- spec 或 ticket 要求時才量。量測時機器不能有其他工作，其他 agent 都得等。
- 好幾個 ticket 都要量時，等它們都做完後，最後一起量一次。
- rebase 會改掉 commit 的 hash。stack 的某一層移動了效能的錨點（`scripts/perf/anchor.txt`，見 [testing.md](testing.md) 的「移動錨點」）時，rebase 之後要改成新的 hash，不然它會指到不在 `main` 歷史裡的 commit。

## 派 subagent 寫 ticket

交接照技能的「交給 subagent」，另外寫明：

- 確認紅燈時用 `KUSHI_EXPECT_RED=1`（見 [testing.md](testing.md) 開頭）。
- 不跑完整的 `pnpm check`，只跑 `pnpm check:fast`、受影響的瀏覽器測試檔，以及自己新增或改過的測試檔的 Firefox 版。完整的檢查由主 agent 在 push 之前跑。

subagent 用自己的 worktree 時，那一層的 PR 開好後就移除，免得佔滿磁碟。
