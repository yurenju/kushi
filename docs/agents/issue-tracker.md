# Issue tracker

Issue 和 spec 放在 GitHub Issues：<https://github.com/yurenju/kushi/issues>。功能需求和問題回報都用 issue，外部的 PR 不用下面的 label 分類。

## Label

| Label             | 意思                               |
| ----------------- | ---------------------------------- |
| `needs-triage`    | 剛記下來，還沒決定要不要做、怎麼做 |
| `needs-info`      | 缺資訊，等回報的人補充             |
| `ready-for-agent` | 範圍已經談定，agent 可以直接實作   |
| `ready-for-human` | 需要人來做                         |
| `wontfix`         | 決定不做                           |

## `flaky`

`flaky` 不是 triage 狀態，它跟上面五個 label 並存：它標記「這是一個不穩測試（flaky test）的紀錄」，一個 issue 追一個測試，或同一個原因造成的幾個測試。CI 遇到重試後才通過的測試，就用 issue 內文裡的測試全名標記找到這個 issue 留言，找不到就開一個標上 `needs-triage` 和 `flaky` 的新 issue。標記的格式與整個流程見 [testing.md](testing.md) 的「測試偶爾失敗」。

`flaky` issue 一樣經過 triage：`needs-triage` 表示還在蒐集紀錄、等討論，`ready-for-agent` 表示討論過、決定要修了；CI 不會自己改成 `ready-for-agent`。修好之後關掉 issue，但保留 `flaky` label 和標記：同一個測試再不穩時，CI 會重新打開它，並把 `ready-for-agent` 換回 `needs-triage`。
