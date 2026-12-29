# 實作一份 spec：這個 repo 的補充

流程照 `build-spec` 技能，這裡只寫這個 repo 才有的規則。

## 檢查

要跑哪些指令見 `CLAUDE.md` 的「Checks」。

- `check` workflow 不限制 PR 的 base，所以 stack 裡的每一層都會跑 CI。
- 新的 push 會取消還在跑的 CI，所以盡量等上一次有結果再 push。
- 直接跑 `pnpm check:fast`，不要接 `| tail`。它本來就只印失敗的部分，接了 pipe 會蓋掉 exit code，曾經因此把沒通過的分支推上去。
- 會寫檔案的測試失敗時，先跑 `df -h /` 再判斷是不是不穩（flaky）：磁碟滿了看起來一樣。

## Review

- 技能說動到同步或刪除的 ticket 做完要馬上 review。這個 repo 裡，動到改名的也算，因為出錯一樣可能弄丟內容。

## UI ticket

- spec 和 ticket 都沒有附設計稿的連結時，先到使用者的 Design canvas 裡找；找不到就問使用者。

## 效能量測

- spec 或 ticket 要求時才量。量測時機器不能有其他工作，其他 agent 都得等。
- 好幾個 ticket 都要量時，等它們都做完後，最後一起量一次。
- rebase 會改掉 commit 的 hash。stack 的某一層移動了效能的錨點（`scripts/perf/anchor.txt`，見 [testing.md](testing.md) 的「移動錨點」）時，rebase 之後要改成新的 hash，不然它會指到不在 `main` 歷史裡的 commit。

## 派 subagent 寫 ticket

交接照技能的「交給 subagent」，另外寫明：

- 確認紅燈時用 `KUSHI_EXPECT_RED=1`（見 [testing.md](testing.md) 開頭）。
- 自己新增或改過的瀏覽器測試檔，也要在 Firefox 上跑一次。

subagent 用自己的 worktree 時，那一層的 PR 開好後就移除，免得佔滿磁碟。
