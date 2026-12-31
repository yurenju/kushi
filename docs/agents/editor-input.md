# 編輯器的輸入與中文輸入法

Kushi 的編輯器是自己寫的（[ADR 0002](../adr/0002-write-our-own-editor.md)），注音這類需要組字的中文輸入法是主要的使用情境，不是例外。動到 `editor/view/` 的輸入處理，或修輸入法相關的 bug 之前，先讀完這份文件。

## 輸入模型

- 文件模型是唯一的真實來源，DOM 只是它的呈現。
- 輸入用 contenteditable 加上 `beforeinput`：平常由編輯器攔下 `beforeinput`，自己更新模型，再重新渲染。
- **組字期間**（`compositionstart` 到 `compositionend`），瀏覽器自己改 DOM，編輯器不重新渲染正在組字的那一段。等 `compositionend` 時，再從 DOM 讀回組好的文字，套用到模型上。Chrome 在組字期間的 `beforeinput` 無法取消，硬攔會讓候選字壞掉。
- 輸入層獨立成一層，把瀏覽器事件轉成編輯指令。之後在 Chromium 上可以換成 EditContext API，其他層不受影響。

### 上下鍵與懸掛的文字

行首的符號（`- [ ]`、`1.`、`>`）和它後面的空格懸掛在文字左邊，各是一個 `position: absolute` 的區塊。Chromium 和 Safari 的引擎（WebKit）按 ↑、↓ 時把每一塊當成獨立的一行，每塊停一次。所以起點或隔壁行有懸掛的文字時，由編輯器移動（`editor.ts` 的 `moveByRow`）：用 `Selection.modify` 一步一步走，直到離開懸掛的文字。不要改成自己算位置再設定選取，設定選取會讓瀏覽器忘記要回到哪個左右位置。Firefox 自己走就對，用 `modify` 反而會忘記，所以不接手。Page Up、Page Down 沒有 `modify` 可用，停在懸掛的文字裡時，移到那一行的文字開頭。

### 表格裡的上下鍵

表格的每一列仍是模型裡的一行，格子是那一行的 `display: table-cell`。↑、↓ 起點在表格裡，或下一步會走進表格時，由編輯器移動（`table-keys.ts`）：Chromium 會在同一列一格一格橫著走，Firefox 會跳過整張表。上面懸掛文字用的 `Selection.modify` 在這裡行不通，因為它走的就是同一條路。

- 做法是用畫面座標找：先在同一格折行的文字之間走，再到上下列的同一欄，最後離開表格。左右的目標位置由編輯器記著，連續按 ↑、↓ 時不變，其他動作會清掉它。
- 隱藏的 `|`、反斜線和格子兩側的空白用 `display: none`，游標才不會停在裡面。只把字縮到 0 時，游標會停在隱藏的字裡，組好的字也會進到錯的位置。
- 空格子裡有一個 `<br>` 元素，游標才放得進去。它不屬於文字，讀回組字時不算。
- ←、→ 走到別的格子，和 Tab、Enter，也由編輯器移動（`packages/core/src/editor/core/table-cells.ts`），只看文字，不看畫面。在同一格裡的 ←、→ 照舊由瀏覽器走，碰到收起的符號時才由編輯器移動。

### 一份內容，好幾個畫面

同一篇筆記可以開在好幾個窗格，所以文字不屬於編輯器：

- **`NoteContent`**（`packages/core/src/editor/core/note-content.ts`）有文字和復原紀錄，各一份。不屬於某個畫面的修改都從這裡進來：`replace`（改寫連結）、`linkTask`、`setTaskStatuses`、`alignTaskLines`、`replaceAll`（換成外面的版本）。`replace` 不是一個復原步驟：復原和重做紀錄裡的每一份文字也一起改寫，所以復原只退回打的字，不會寫回舊的連結。`addOutsideStep` 在紀錄裡放一個不改文字的步驟（把筆記裡的圖片轉成 WebP），輪到它時叫它自己去復原或重做；它說沒有事可做（已經從通知復原了）就跳過，接著退回更早的一步。`onTextChange` 也在這裡，哪一格改的都會通知一次。
- **`EditorView`**（`mountEditor`）是它的一個畫面，只有自己的游標與選取、收合、捲動位置和組字。給 `mountEditor` 一段文字時，它自己建一份內容（Canvas 的文字卡片、任務說明）；給一個 `NoteContent` 時，和其他畫面共用。修改先記進內容（`record`），自己畫完再 `tell`，其他畫面從 `follow` 收到改了哪幾行、自己的選取該在哪裡。只有一個畫面時沒有其他人要通知，每個按鍵的工作和以前一樣。
- **存檔**在 `apps/web/src/app/vault/note-editing.ts`（`openForPanes`），一篇打開的筆記一份：第一格打開它，之後的窗格用 `OpenNote.showIn` 加入，最後一格離開時才關，復原紀錄交給 `LeftNotes`（`left-notes.ts`），再打開時內容相同才拿回來。不要做成兩個各自存檔的編輯器再互相同步：每次存檔都會被另一個當成外面的修改。
- `openNotes`（`open-notes.ts`）以路徑記著打開的筆記（`OpenNote`，共用的），`inPane()` 才是某一格自己的部分（`NoteInPane`）。

## 組字中的規則

- 組字中按 Enter 只是選字，不換行，也不觸發任何自動功能。判斷「正在組字」要同時看 `event.isComposing` 和 `keyCode === 229`，因為 Safari 的 `compositionend` 會比對應的 `keydown` 先到。
- **一個畫面在組字時，內容不會被任何人改。** 瀏覽器正在改那幾行的 DOM，模型裡的行數和位置要維持原樣，結束時才讀得回來。所以外面的修改和其他畫面的修改都先排隊（`whenFree`、`waiting`），組字結束、組好的字進了內容之後才照順序套用；排隊的修改會先換算到那時的位置。`replaceAll` 不排隊，呼叫的人要先等 `composed()`。
- 組字中的字只在自己那一格，其他畫面等它進了內容才更新。重畫別的畫面不影響組字（Chromium 和 Firefox 都實測過）；焦點離開才會結束組字，所以焦點已經不在的組字，會在下一個修改之前先收尾。
- 組字中的文字不觸發 Markdown 的即時轉換，例如清單符號、標題。轉換等組字結束、文字確定後再判斷。
- 選了字才組字，而且按的可能是包住文字的符號（`「`、`＊`，見 `packages/core/src/editor/core/wrapping.ts`）時，`keydown`（`keyCode` 229）先把游標移到被選的字前面，讓它留在畫面上（`held-selection.ts`）。瀏覽器在那裡組字，模型的選取不變；被選的字用 CSS Custom Highlight 畫出選取的底色，後面放一個沒有文字的元素，用 `::after` 預覽對應的符號，組字中只改它的屬性。
  - `event.code` 只用來猜，**要不要包住看送出的文字**，不看按鍵。送出的不是符號時，照一般打字取代選取的字。
  - 沒有先收到 `keydown` 時（Safari 先送 `compositionstart`），被選的字會暫時消失，送出後補回來。
  - 取消組字時，被選的字和選取都回來；按了鍵卻沒有開始組字時，放開鍵就還原。
- 空行比有字的行矮。在空行上組字時，緩衝區一有字，那一行就用有字的高度，不等送出（`showComposedText`）。只在行的元素上加屬性，不動裡面的文字，不然會打斷組字。

## Canvas 裡的編輯器

文字卡片的編輯器在 Canvas 的平面裡，和卡片一起用 `transform` 縮放（`app/canvas/card-writing.ts`）。文字的排版、點擊、選取、上下鍵和瀏覽器自己的游標（輸入法的候選視窗跟著它）都照 `transform` 走，50%、100%、150% 實測沒有位移。改用 CSS `zoom` 蓋在上面的話，字距會跟著比例變，開始編輯時文字會跳 1px 左右，所以不用。

- **座標有兩種**：`getBoundingClientRect` 是視窗的像素，`getComputedStyle`、`scrollTop`、樣式裡的長度是編輯器自己的。混用時要乘除 `EditorOptions.plane` 的 `scale()`。改到自己畫的東西（游標、連結建議、程式碼區塊的捲動）時，`editor.scaled.test.ts` 要過。
- Canvas 移動時沒有 `scroll` 事件：浮在文字旁邊的東西由 `EditorView.moved()` 重新放。
- 編輯器要拿掉之前先呼叫 `endComposition()`，組到一半的字才會留著；拿掉或換掉正在組字的編輯器會打斷輸入法，所以外面的改動等組字結束才套用（`CardWriting.composed`）。

## 錄製與重播

CDP 的 `Input.imeSetComposition` 只能模擬一般的組字，模擬不出各平台輸入法真實的事件順序。所以用兩種方法測試：

1. **錄製與重播**：在 dev 環境的事件錄製頁上，用真實的輸入法打字，把完整的事件序列（`keydown`、`beforeinput`、`composition*`、`input`）存成 fixture，再在瀏覽器測試裡重播。
2. **人工檢查清單**：重播也驗證不了的部分（例如候選視窗的位置），每個里程碑結束前親手跑一次。

CDP 只有 Chromium 有，所以用它模擬組字的測試只在 Chromium 跑（見 [testing.md](testing.md)），Firefox 上的組字靠人工檢查。

### 要錄的組合

輸入事件的差異主要來自瀏覽器引擎和平台（桌面鍵盤或手機虛擬鍵盤）。下面每個組合各代表一類：

| 組合                     | 代表的類型                               | 什麼時候錄 |
| ------------------------ | ---------------------------------------- | ---------- |
| Windows Chrome + 新酷音  | Windows 桌面、Blink                      | M1         |
| macOS Chrome + 原生注音  | macOS 桌面、Blink                        | M1         |
| Pixel 預設鍵盤（Gboard） | Android 虛擬鍵盤，連英文單字也會進入組字 | 做手機版時 |
| iPhone 原生注音          | iOS、WebKit                              | 做手機版時 |

Windows 微軟注音和 macOS 小麥輸入法只放進人工檢查清單，不錄。

### 每個組合先錄這些情境

- 打一段詞
- 用 Enter 選字
- 在列首，以及 `#`、`-` 後面組字
- 組字中按退格
- 組字到一半按 Esc 取消
- 連結建議開著時（打了 `[[` 之後）組字：用方向鍵與 Enter 選字、送出、按 Esc 取消。連結建議在組字中不變，送出後才依新字篩選，取消後回到組字前的樣子

之後每修一個輸入法的 bug，就把重現它的事件序列錄成新的 fixture，當作回歸測試。
