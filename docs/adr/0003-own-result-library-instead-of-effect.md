# 錯誤處理用自己寫的小型 Result library，不引入 Effect

Kushi 主要由 AI agent 開發，希望每一種可能的失敗都寫在型別上，漏處理就編譯不過，讓 agent 從 `tsc` 的輸出就找得到問題。Effect 做得到這點，但它同時帶來依賴注入、併發、排程等一整套執行模型，學習曲線陡，agent 也常寫出舊版的 API。所以只借用 Effect 的幾個概念，在 `src/lib/result/` 自己寫一個小 library：`Result<T, E>` 和 `AsyncResult`、帶 `_tag` 的錯誤類別加上窮舉的 `match`、類似 `Effect.gen` 的 generator 語法，以及「預期錯誤」和「缺陷」的區分。

## Considered Options

- **Effect**：功能最完整，但要整個專案配合它的執行模型；React 元件和編輯器內部的命令式程式碼硬套進去，只會更難讀。
- **neverthrow**：輕量，但沒有 generator 語法，串接多個 `Result` 很冗長；錯誤類型的慣例和 lint 規則還是要自己補。

## Consequences

- 預期錯誤（檔案不存在、遠端衝突等）一律寫在 `Result` 的型別裡；缺陷（程式的 bug、不變條件被破壞）用 `panic()` 或 `unreachable()` 丟出，不進型別。
- 規則由 lint 強制：`throw` 只能出現在 `panic()` / `unreachable()` 裡，`try/catch` 只能出現在包裝外部 API 的 `fromPromise` / `tryCatch` 裡。
- 依賴注入、retry、併發控制都不做。轉接器（Adapter）只是一個方法都回傳 `AsyncResult` 的 interface，透過參數傳入，測試時換成記憶體版本。
