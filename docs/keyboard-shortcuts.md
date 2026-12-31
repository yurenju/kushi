# 快速鍵

新增或修改快速鍵（Keyboard Shortcut）之前先讀這份文件：怎麼挑鍵、哪些鍵不能用、怎麼判斷按鍵，以及目前所有的快速鍵。用詞見 `GLOSSARY.md` 的「快速鍵」與「命令鍵」。

## 用詞

- **快速鍵**：不說「熱鍵」、Hotkey、Keybinding。
- **命令鍵（Command Key）**：Apple 平台是 ⌘，其他平台是 Ctrl。下文的「命令鍵+P」在 macOS 是 ⌘P，在 Windows 是 Ctrl+P。不說 Mod。

## 範圍

- 每個快速鍵都要在一般的瀏覽器分頁裡能用，不能只在安裝成 PWA 的獨立視窗裡成立。獨立視窗會多放出幾個鍵給網頁（例如命令鍵+T），但這些鍵不用。
- 逐一檢查衝突的平台：macOS 和 Windows 上的 Chromium。Linux 跟 Windows 一樣。
- Firefox 和 Safari 上已知的衝突記在下方，但不擋。iPad 接實體鍵盤的情況做手機版時再補。

## 挑鍵的順序

1. **Obsidian 有的功能，沿用 Obsidian 的預設鍵**，例如命令鍵+P 開命令面板、命令鍵+O 快速切換。
2. Obsidian 的預設鍵撞到下方「不能用的鍵」時，另外挑一個，並在一覽表的「Obsidian」欄記下原本的鍵。例如 Obsidian 的命令鍵+N 新筆記在瀏覽器裡攔不到。
3. Obsidian 沒有的功能，參考 VS Code 這類編輯器的慣例。
4. 都沒有慣例，才自己定。

## 不能用的鍵

這裡的三級清單以 `packages/core/src/core/keyboard/blocked-keys.ts` 為準，測試用的是那份；改一邊就要同步改另一邊。

### 第一級：瀏覽器保留

在這些鍵上呼叫 `preventDefault()` 也沒有用，瀏覽器照樣執行自己的動作：

- 命令鍵+N、命令鍵+T、命令鍵+W
- 命令鍵+Shift+N、命令鍵+Shift+T、命令鍵+Shift+W
- Ctrl+Tab、Ctrl+Shift+Tab、Ctrl+PageUp、Ctrl+PageDown
- macOS 的 ⌘Q

### 第二級：作業系統攔走

網頁根本收不到這些鍵：

- **macOS**：
  - ⌘Space（Spotlight）、⌘Tab、⌘`、⌘H、⌘M
  - ⌘⇧3、⌘⇧4、⌘⇧5（截圖）
  - Ctrl+方向鍵（Mission Control）
  - **Ctrl+Space（切換輸入法）**
  - ⌘⇧/（說明選單搜尋）
- **Windows**：
  - 所有 Win 鍵組合、Alt+Tab、Alt+F4、Ctrl+Alt+Delete
  - **輸入法相關：Ctrl+Space、Ctrl+Shift、Alt+Shift，單按 Shift（切換中英），Shift+Space（切換全形／半形）**

輸入法相關的鍵對中文使用者最要緊，一個都不能碰。

### 第三級：常駐工具和擴充功能

這些工具會比網頁先拿到按鍵。它們不可能全部列完，所以只列已知的；每踩到一個就補進來：

| 工具      | 鍵                 | 用途     |
| --------- | ------------------ | -------- |
| 1Password | 命令鍵+\           | 填入     |
| 1Password | 命令鍵+Shift+Space | 快速存取 |
| Bitwarden | Ctrl+Shift+L       | 自動填入 |

## 少用的鍵

這些鍵攔得到，但攔下來使用者就失去了習慣的功能。要有理由才用，例如 Obsidian 也用同一個鍵：

- **基本編輯鍵**：命令鍵加 A、C、V、X、Z、Y。這些保持原本的意思，不拿來做別的事。
- **瀏覽器功能**：
  - 命令鍵+F（尋找）、命令鍵+L（網址列）、命令鍵+R 和 F5（重新整理）
  - 命令鍵+D（加書籤）、命令鍵+H（歷史紀錄）、命令鍵+J（下載）
  - 命令鍵+1～9（切換分頁）
  - F11、F12、命令鍵+Shift+I（DevTools）
- **值得攔的**：命令鍵+S、命令鍵+P、命令鍵+K、命令鍵+/。另存網頁、列印這些原本的功能，對筆記 app 沒有用處。攔了命令鍵+P，就要在選單裡留一個「列印」：命令鍵+P 已經是命令面板，「列印…」是命令面板裡的命令。

Canvas 打開時攔下命令鍵+F，改成找卡片：Canvas 只畫出畫面附近的卡片，縮小時連名稱都沒有，瀏覽器的尋找找不到其他的。只在有東西的 Canvas 上攔；筆記和其他頁面、空的或讀不懂的 Canvas，命令鍵+F 照樣是瀏覽器的尋找。

## 修飾鍵與按鍵判斷

- **主要組合**是「命令鍵+字母」和「命令鍵+Shift+字母」。
- **不用 Ctrl+Alt+字母**：歐洲鍵盤配置的 AltGr 就是 Ctrl+Alt，會吃掉使用者要打的字元。
- **macOS 不用 Option+字母**：Option 是用來打特殊字元的，例如 Option+E 是重音符號。
- **macOS 不用 Ctrl+字母**：文字欄位裡的 Ctrl+P、N、A、E、K 是 Emacs 風格的游標和刪除鍵。
- **判斷命令鍵**時要排除另一個鍵：macOS 是「有 `metaKey`、沒有 `ctrlKey`」，其他平台是「有 `ctrlKey`、沒有 `metaKey`」。
- **字母看 `event.key`**，不分大小寫，這樣 Dvorak 這類配置的使用者按的就是鍵帽上的字母。
- **標點和符號看 `event.code`**：它們的 `key` 會隨鍵盤配置和 Shift 改變，例如 Shift+\ 的 `key` 是 `|`。
- **組字中不觸發**：`event.isComposing` 或 `keyCode === 229` 時直接跳過，見 [editor-input.md](agents/editor-input.md)。
- **只在真的處理了才呼叫 `preventDefault()`**，沒有對應動作的組合一律放行。例外是「今天」、Canvas 的「找卡片」、「切換到下一格」和「關閉這一格」：其他對話框開著時不執行，但照樣攔下來，才不會跳出瀏覽器的書籤視窗或尋找列。這類快速鍵用 `app/shell/leave-page.ts` 的 `leavePage`；切換窗格時焦點要跟過去，不能先離開輸入框，用同一個檔案的 `underNoDialog`。
- **按住不放只執行一次**：全域快速鍵重複送出的 `keydown`（`event.repeat`）照樣攔下來，但不再執行。

## 作用範圍與單鍵

快速鍵的作用範圍分三層，範圍小的優先：

1. **全域**：焦點在哪裡都有效，例如開合側欄。
2. **編輯器**：焦點在筆記文字裡才有效，例如復原。
3. **元件**：焦點在目錄樹、選單、對話框這類元件裡才有效，例如目錄樹的 F2。

規則：

- 焦點在文字輸入框時（例如改名框），只放行全域快速鍵。
- 全域和編輯器層的快速鍵一定要有命令鍵。
- 不加修飾鍵的單鍵只能用在元件層，而且焦點不能在文字輸入裡。
- 方向鍵、Home、End、Tab、Enter、Escape 照元件各自的 ARIA 模式或文字編輯的慣例運作，不另外定義。它們是導覽與編輯鍵，不是登記的快速鍵，所以不受「一定要有命令鍵」的限制，例如編輯器裡的 Tab 縮排、Home 到行首。

## 顯示

- 選單項目和按鈕的 tooltip 都要標出快速鍵。按鈕用 `app/shell/with-shortcut.ts` 的 `withShortcut` 寫成「關閉這一格（Ctrl+Shift+X）」；快速鍵已經寫在按鈕裡的（側欄的「搜尋」「今天」）不用。只有圖示、沒有快速鍵的選單按鈕，tooltip 是它的名稱。
- macOS 用符號，依 ⌃⌥⇧⌘ 的順序寫，例如 ⌘⇧\。
- 其他系統用文字加「+」，例如 Ctrl+Shift+\。
- 快速鍵清單用命令鍵+/ 打開（/ 和 ? 是同一顆鍵）。清單畫面還沒做。

## 集中登記與自訂

- 所有命令（Command）登記在命令登記表 `packages/core/src/core/keyboard/commands.ts`，每個都有固定的命令名稱（例如 `toggleSidebar`）、顯示名稱，快速鍵可有可無。命令面板和快速鍵都從這裡讀。程式裡判斷快速鍵一律透過登記表（`editor/view` 的 `isShortcut`），不自己比對按鍵。
- 命令做什麼、現在能不能用，由 app 決定：`app/shell/commands.ts` 的 `CommandActions` 給每個命令一個動作，沒給的就是現在不能用，命令面板不列，全域快速鍵也不攔。主區的頁面自己才有的命令（Canvas 的「找卡片」），由頁面用 `useOfferCommands` 交給外殼，頁面離開就沒有。選單（筆記庫選單、頂列 ⋯）的項目也是命令：`app/shell/menu-button.tsx` 的 `MenuButton` 照給它的命令名稱列出有動作的那些，名稱和快速鍵都從登記表讀，所以選單和命令面板的條件一樣；選單裡的名稱和命令不同時，登記在 `menuTitle`（命令「設定」在選單裡是「設定…」）。
- 只登記命令。導覽與編輯鍵（見上方「作用範圍與單鍵」）留在各元件裡。
- 之後會開放使用者自訂快速鍵，命令名稱就是自訂時對應的鍵值，所以一旦定了就不要改名。現在還不做自訂。
- `packages/core/src/core/keyboard/problems.test.ts` 檢查登記表：每個鍵都不在三級「不能用的鍵」裡；同一範圍內不互撞，全域的鍵也不能和任何範圍的鍵相同；全域與編輯器的快速鍵一定要有命令鍵。新增的快速鍵有問題時，測試會失敗並說明是哪個命令、哪組鍵、為什麼。「少用的鍵」不在檢查範圍內，挑鍵時自己判斷。

## 一覽表

新增、修改快速鍵時同步更新這兩張表。

### 命令

登記在 `packages/core/src/core/keyboard/commands.ts` 的命令中，有快速鍵的，以及挑過鍵但決定不設的。

| 命令                           | 命令名稱           | macOS       | 其他系統             | 範圍   | Obsidian | 備註                                                                                                                                                                                       |
| ------------------------------ | ------------------ | ----------- | -------------------- | ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 開合側欄                       | `toggleSidebar`    | ⌘⇧\         | Ctrl+Shift+\         | 全域   | 無預設鍵 | 命令鍵+\ 是 1Password 的填入鍵；手機版面沒有側欄，這個命令不在                                                                                                                             |
| 快速切換                       | `quickSwitcher`    | ⌘O          | Ctrl+O               | 全域   | 同       | 取代瀏覽器的「開啟檔案」                                                                                                                                                                   |
| 命令面板                       | `commandPalette`   | ⌘P          | Ctrl+P               | 全域   | 同       | 取代瀏覽器的列印；列印改從 ⋯ 或命令面板的「列印…」                                                                                                                                         |
| 新增筆記                       | `newNote`          | 無          | 無                   |        | 命令鍵+N | 瀏覽器保留了命令鍵+N；從側欄底部的「＋ 新增筆記」、手機版面右下角的「＋」或命令面板執行                                                                                                    |
| 新增 Canvas                    | `newCanvas`        | 無          | 無                   |        | 無預設鍵 | 從目錄樹的選單或命令面板執行；手機版面沒有                                                                                                                                                 |
| 新增任務                       | `newTask`          | ⌘⇧K         | Ctrl+Shift+K         | 全域   | 無預設鍵 | 叫出快速新增。Edge 用它複製分頁，Firefox 用它開網頁主控台，見最下面                                                                                                                        |
| 今天                           | `today`            | ⌘⇧D         | Ctrl+Shift+D         | 全域   | 無預設鍵 | 打開今天的每日筆記，還沒有就打開那一天；對話框開著時不執行。取代瀏覽器的「將所有分頁加入書籤」，見最下面                                                                                   |
| 切換到下一格                   | `nextPane`         | ⌘⇧E         | Ctrl+Shift+E         | 全域   | 無預設鍵 | 兩格以上時才有，藏起來的也算，最後一格的下一格是第一格；只有一格時放行。對話框開著時不執行。瀏覽器保留了 Ctrl+Tab。Edge、Firefox 另有用途，見最下面                                        |
| 切換到上一格                   | `previousPane`     | 無          | 無                   |        | 無預設鍵 | 兩格以上時才有；從命令面板執行。「下一格」會繞回來，所以不另設鍵                                                                                                                           |
| 關閉這一格                     | `closePane`        | ⌘⇧X         | Ctrl+Shift+X         | 全域   | 命令鍵+W | 兩格以上時才有；只有一格時放行。對話框開著時不執行，按住不放只關一格。瀏覽器保留了命令鍵+W。Edge 另有用途，見最下面                                                                        |
| 向右分割                       | `splitRight`       | 無          | 無                   |        | 無預設鍵 | ⋯ 裡也有；手機版面沒有。放不下時停用                                                                                                                                                       |
| 在目錄樹中顯示                 | `showInFileTree`   | ⌘⇧J         | Ctrl+Shift+J         | 全域   | 無預設鍵 | 打開側欄的目錄樹，焦點移到正在用的窗格裡那個檔案的列；沒有打開檔案、檔案不在目錄樹裡，或手機版面時放行。對話框開著時不執行。Xcode 的同一個功能也是 ⌘⇧J。Chrome、Firefox 另有用途，見最下面 |
| 任務                           | `tasks`            | 無          | 無                   |        | 無預設鍵 | 打開任務頁；從側欄的「任務」或命令面板執行                                                                                                                                                 |
| 一週                           | `week`             | 無          | 無                   |        | 無預設鍵 | 打開今天所在的一週；從命令面板執行                                                                                                                                                         |
| 一個月                         | `month`            | 無          | 無                   |        | 無預設鍵 | 打開今天所在的那個月；從命令面板執行                                                                                                                                                       |
| 設定                           | `settings`         | 無          | 無                   |        | 命令鍵+, | 打開設定頁；從筆記庫選單的「設定…」或命令面板執行                                                                                                                                          |
| 深色                           | `toggleTheme`      | 無          | 無                   |        | 無預設鍵 | 切換深淺色；從命令面板執行，設定頁的「外觀」也能選                                                                                                                                         |
| 版本                           | `version`          | 無          | 無                   |        | 無預設鍵 | 看目前版本與更新；從命令面板執行，設定頁的「關於」也有                                                                                                                                     |
| 快速鍵清單                     | `showShortcuts`    | ⌘/          | Ctrl+/               | 全域   | 無預設鍵 | 保留，還沒做                                                                                                                                                                               |
| 復原                           | `undo`             | ⌘Z          | Ctrl+Z               | 編輯器 | 同       | 焦點在 Canvas 上時復原 Canvas 的修改                                                                                                                                                       |
| 重做                           | `redo`             | ⌘⇧Z         | Ctrl+Shift+Z、Ctrl+Y | 編輯器 | 同       | 焦點在 Canvas 上時重做 Canvas 的修改                                                                                                                                                       |
| 全選                           | `selectAll`        | ⌘A          | Ctrl+A               | 編輯器 | 同       | 焦點在 Canvas 上時選取所有卡片和群組                                                                                                                                                       |
| 全部收合                       | `foldAll`          | 無          | 無                   |        | 無預設鍵 | 收起筆記的每一個標題，不動清單和 callout；⋯ 裡也有。筆記裡沒有能收合的標題或清單時不在                                                                                                     |
| 全部展開                       | `unfoldAll`        | 無          | 無                   |        | 無預設鍵 | 標題和清單都展開，不動 callout；⋯ 裡也有。條件同「全部收合」                                                                                                                               |
| 收合或展開這一節               | `foldSection`      | 無          | 無                   |        | 無預設鍵 | 從命令面板執行；對象是游標所在的項目或標題，都不是時用上面最近的標題                                                                                                                       |
| 變成任務或改期                 | `lineTask`         | ⌘Enter      | Ctrl+Enter           | 編輯器 | 無預設鍵 | 游標在勾選框或任務行時打開選日期的選單；在別的地方放行                                                                                                                                     |
| Canvas：找卡片                 | `findCard`         | ⌘F          | Ctrl+F               | 全域   | 同       | 只在有東西的 Canvas 打開時，焦點在側欄也可以；其他頁面放行給瀏覽器的尋找。對話框開著時不執行。上方的放大鏡也能打開，見「少用的鍵」                                                         |
| Canvas：加入筆記…              | `addNote`          | 無          | 無                   |        | 無預設鍵 | 在能編輯的 Canvas 上，加在畫面中間；從頂列的「＋ 加入」、空白處的右鍵選單或命令面板執行                                                                                                    |
| Canvas：新增文字卡片           | `addTextCard`      | 無          | 無                   |        | 無預設鍵 | 在能編輯的 Canvas 上，加在畫面中間；從頂列的「＋ 加入」、空白處的右鍵選單、雙擊空白處或命令面板執行                                                                                        |
| Canvas：新增群組               | `addGroup`         | 無          | 無                   |        | 無預設鍵 | 在能編輯的 Canvas 上，加在畫面中間，接著寫名稱；從頂列的「＋ 加入」、空白處的右鍵選單或命令面板執行                                                                                        |
| Canvas：把選取的兩張卡片連起來 | `connectSelected`  | 無          | 無                   |        | 無預設鍵 | 剛好選了兩張卡片或群組時才有；從工具列、右鍵選單的「連起來」或命令面板執行                                                                                                                 |
| Canvas：把選取的東西變成群組   | `groupSelected`    | 無          | 無                   |        | 無預設鍵 | 選了兩個以上的卡片或群組時才有；從工具列、右鍵選單的「變成群組」或命令面板執行                                                                                                             |
| Canvas：打開選取的東西的選單   | `selectionMenu`    | 無          | 無                   |        | 無預設鍵 | 顏色、箭頭、改接連線都在裡面；其他系統也可以按選單鍵或 Shift+F10，Mac 沒有這個鍵，從命令面板執行                                                                                           |
| 側欄：改名                     | `renameEntry`      | F2          | F2                   | 側欄   |          | 目錄樹和筆記清單的列；主筆記在清單裡改任務的標題。不能改名時（例如離線）不改名，通知原因，例如「離線時無法改名。」                                                                         |
| 側欄：刪除                     | `deleteEntry`      | ⌘⌫          | Delete               | 側欄   |          | 目錄樹和筆記清單的列；檔案和目錄都可以，先跳確認對話框                                                                                                                                     |
| Canvas：從 Canvas 移除         | `removeFromCanvas` | Delete 或 ⌫ | Delete 或 Backspace  | Canvas | 同       | 有選取的東西時才有；連線一起拿掉，筆記還在                                                                                                                                                 |
| Canvas：放大                   | `zoomIn`           | + 或 =      | 同左                 | Canvas | 無預設鍵 | 主鍵盤和數字鍵盤都可以；單鍵，因為命令鍵的 + 和 - 是瀏覽器的縮放                                                                                                                           |
| Canvas：縮小                   | `zoomOut`          | -           | 同左                 | Canvas | 無預設鍵 |                                                                                                                                                                                            |
| Canvas：看全部                 | `zoomToFit`        | ⇧1          | Shift+1              | Canvas | 同       |                                                                                                                                                                                            |

### 導覽與編輯鍵

不登記，照元件各自的 ARIA 模式或文字編輯的慣例運作。

| 用途                                 | macOS                                                                       | 其他系統                   | 在哪裡 | Obsidian | 備註                                                                                                                                                                               |
| ------------------------------------ | --------------------------------------------------------------------------- | -------------------------- | ------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 縮排、凸排清單項目                   | Tab、⇧Tab                                                                   | Tab、Shift+Tab             | 編輯器 | 同       | 只在清單裡                                                                                                                                                                         |
| 在選取的字兩旁加上符號               | `「`、`『`、`[`、`［`、`【`、`*`、`＊`、`~`、`～`、`=`、`＝`、`` ` ``、`｀` | 同左                       | 編輯器 |          | 看輸入的字元，不看按鍵，所以注音模式也能用。`「` 包成 `「 」`，其他寫成半形的格式符號，`『`、`［`、`【` 是 `[ ]`。沒有選取，或選取碰到程式碼區塊、屬性區、表格的好幾格時，照舊輸入 |
| 到行首                               | ⌘←、Home                                                                    | Home                       | 編輯器 | 同       |                                                                                                                                                                                    |
| 到行尾                               | ⌘→                                                                          | End                        | 編輯器 | 同       | 停在畫面上那一行的行尾                                                                                                                                                             |
| 從正文第一行到筆記名稱               | ↑                                                                           | 同左                       | 編輯器 | 同       | 游標在第一行                                                                                                                                                                       |
| 連結建議：選擇、插入、關閉           | ↑↓、Enter 或 Tab、Esc                                                       | 同左                       | 元件   | 同       |                                                                                                                                                                                    |
| 表格：在格子之間走                   | ↑↓←→                                                                        | 同左                       | 元件   |          | 游標在格子裡時，下面幾列也是。第一格的 Shift+Tab 不動                                                                                                                              |
| 表格：換格、到下一列                 | Tab、⇧Tab、Enter                                                            | Tab、Shift+Tab、Enter      | 元件   |          | Enter 到下一列的同一欄。最後一格的 Tab、最後一列的 Enter 新增一列；最後一列全空時，Enter 刪掉它並離開表格。組字中是輸入法的                                                        |
| 表格：格子裡換行                     | ⇧Enter                                                                      | Shift+Enter                | 元件   |          | 寫成 `<br>`                                                                                                                                                                        |
| 表格：刪掉空的一列                   | ⌫                                                                           | Backspace                  | 元件   |          | 整列都空時，游標到上一列的同一欄；表頭不會刪掉                                                                                                                                     |
| 建立表格                             | Enter                                                                       | 同左                       | 編輯器 |          | 在 `\| 名稱 \| 價格 \|` 這樣一行的行尾，補上分隔列和空列。引用和 callout 裡也一樣，每行都有 `>`。下一行已是分隔列，或在程式碼區塊裡時不補                                          |
| 筆記清單：移動、打開                 | ↑↓、Home、End、Enter                                                        | 同左                       | 元件   |          | 只佔一個 Tab 停留點                                                                                                                                                                |
| 篩選鈕：移動、選取                   | ←→、Home、End、Enter 或空白鍵                                               | 同左                       | 元件   |          | 兩排各佔一個 Tab 停留點                                                                                                                                                            |
| 在旁邊的窗格打開                     | ⌘⇧+點擊                                                                     | Ctrl+Shift+點擊            | 元件   |          | 側欄的筆記、Canvas、「今天」「任務」，筆記裡的 `[[ ]]` 連結，和任務的主筆記。單按修飾鍵不做事，所以不碰到切換輸入法的 Ctrl+Shift                                                   |
| 快速切換：在旁邊的窗格打開           | ⌘Enter                                                                      | Ctrl+Enter                 | 元件   |          | 建立列也一樣                                                                                                                                                                       |
| 窗格之間的線：調整寬度、最窄、最寬   | ←→、Home、End                                                               | 同左                       | 元件   |          | 每次 16px                                                                                                                                                                          |
| 側欄的線：調整寬度、最窄、最寬       | ←→、Home、End                                                               | 同左                       | 元件   |          | 每次 16px                                                                                                                                                                          |
| 目錄樹：移動、展開、收合、打開       | ↑↓←→、Home、End、Enter                                                      | 同左                       | 元件   |          | ARIA tree 模式                                                                                                                                                                     |
| 目錄樹：從目前的檔案那一列回到它     | Enter                                                                       | 同左                       | 元件   |          | 焦點回到筆記，游標在原本的位置；Canvas 是焦點回到 Canvas                                                                                                                           |
| 目錄樹：連了任務的目錄的方框         | Tab 到方框、Enter 或空白鍵打開、← 回到那一列                                | 同左                       | 元件   |          | 只有焦點所在的那一列的方框在 Tab 順序裡                                                                                                                                            |
| 選單：移動                           | ↑↓、Home、End                                                               | 同左                       | 元件   |          |                                                                                                                                                                                    |
| 目錄的下拉：退回上一層               | ←                                                                           | 同左                       | 元件   |          | 往下鑽之後才有作用                                                                                                                                                                 |
| 改名框：確認、取消                   | Enter、Esc                                                                  | 同左                       | 元件   |          |                                                                                                                                                                                    |
| 筆記名稱：改名、取消、到正文         | Enter、Esc、↓                                                               | 同左                       | 元件   |          |                                                                                                                                                                                    |
| Canvas：移動選取的卡片，或畫面       | ↑↓←→                                                                        | 同左                       | 元件   |          | 卡片每次 20，加 Shift 是 100，群組連裡面的一起；沒有選取卡片或群組時移動畫面，每次 80px                                                                                            |
| Canvas：選取、打開有焦點的卡片       | 空白鍵、Enter                                                               | 同左                       | 元件   |          | 文字卡片的 Enter 是開始編輯，連線是寫文字，群組是改名；只選了一條連線或一個群組時不用有焦點                                                                                        |
| Canvas：加選或取消有焦點的卡片       | ⇧Enter                                                                      | Shift+Enter                | 元件   |          | 群組和連線也可以。不用 Shift+空白鍵：Windows 的輸入法用它切換全形／半形                                                                                                            |
| Canvas：調整選取的卡片大小           | ⌘⇧ 加 ↑↓←→                                                                  | Ctrl+Shift 加 ↑↓←→         | 元件   | 無預設鍵 | 只選了一個時；→ 變寬、← 變窄、↓ 變高、↑ 變矮，每次 20，左上角不動，最小 80×60。見下面「Canvas 調整大小的鍵」                                                                       |
| Canvas：捲動選取的卡片               | PageUp、PageDown、Home、End                                                 | 同左                       | 元件   |          |                                                                                                                                                                                    |
| Canvas：走過群組和卡片               | Tab、Shift+Tab                                                              | 同左                       | 元件   |          | 按過 Esc 就離開 Canvas。在連線上（選單的「選取連線」）先走過同一張卡片的連線，再到下一張                                                                                           |
| Canvas：結束寫連線的文字、群組的名稱 | Enter、Esc、Tab、⇧Tab                                                       | Enter、Esc、Tab、Shift+Tab | 元件   |          | 連線的文字用 Shift+Enter 換行。寫的都留著，Esc 也是；組字中是輸入法的                                                                                                              |
| 找卡片：選擇、前往、關閉             | ↑↓、Enter、Esc                                                              | 同左                       | 元件   |          | Tab 離開也會關閉                                                                                                                                                                   |
| Canvas：貼上圖片                     | ⌘V                                                                          | Ctrl+V                     | 元件   |          | 焦點在 Canvas 上，或整頁都沒有焦點時；剪貼簿裡沒有圖片時放行。文字卡片和輸入框裡的是它們自己的                                                                                     |
| Canvas：停止拖曳、取消選取           | Esc                                                                         | 同左                       | 元件   |          | 焦點回到 Canvas；拖曳中按著 Shift 等修飾鍵也有效                                                                                                                                   |
| Canvas：結束編輯文字卡片             | Esc、Tab、⇧Tab                                                              | Esc、Tab、Shift+Tab        | 元件   |          | Esc 之後焦點在卡片上，按著修飾鍵也有效；Tab 到下一張，在清單裡是縮排。組字中是輸入法的。編輯時 Canvas 的其他鍵都是編輯器的，要縮放用命令鍵+滾輪或縮放列                            |
| 刪除對話框：取消                     | Esc                                                                         | 同左                       | 元件   |          | 焦點先在「取消」                                                                                                                                                                   |
| 搬移對話框：選擇、確認               | ↑↓、Enter                                                                   | 同左                       | 元件   |          |                                                                                                                                                                                    |
| 快速切換：選擇、打開、關閉           | ↑↓、Enter、Esc                                                              | 同左                       | 元件   | 同       |                                                                                                                                                                                    |
| 快速新增：新增、關閉                 | Enter、Esc                                                                  | 同左                       | 元件   |          | 先關日期欄位                                                                                                                                                                       |
| 命令面板：選擇、執行、關閉           | ↑↓、Enter、Esc                                                              | 同左                       | 元件   | 同       |                                                                                                                                                                                    |
| 月曆：移動、打開、關閉               | ↑↓←→、Home、End、PageUp、PageDown、Enter 或空白鍵、Esc                      | 同左                       | 元件   |          | 超出這個月就換月                                                                                                                                                                   |

### Canvas 調整大小的鍵

其他的組合都有人用了：方向鍵加 Shift 是移動 100；macOS 的 ⌘← 是瀏覽器的上一頁，Ctrl+方向鍵是 Mission Control；Windows 的 Alt+← 也是上一頁，Alt+Shift 是切換輸入法；Chrome 在 macOS 用 ⌘⌥← 換分頁。命令鍵+Shift+方向鍵在文字裡是「選到行首、行尾」，Canvas 上沒有文字可選，所以拿來用。Windows 的 Ctrl+Shift 切換鍵盤配置，只在中間沒按別的鍵時才算。Safari 可能用 ⌘⇧←→ 換分頁，沒有實測；撞到時還是可以拖邊和角。

## 其他瀏覽器的已知衝突

- **Firefox** 的 Ctrl+Shift+E（macOS 是 ⌘⌥E）是開發者工具的[網路監測器](https://firefox-source-docs.mozilla.org/devtools-user/keyboard_shortcuts/)，會撞到「切換到下一格」。沒有實測網頁攔不攔得到；攔不到就從命令面板執行。
- **Firefox**（Windows、Linux）：Ctrl+Shift+K 是[網頁主控台](https://firefox-source-docs.mozilla.org/devtools-user/web_console/)，會撞到新增任務。macOS 上主控台是 ⌘⌥K，沒有衝突。改從命令面板的「新增任務」打開。
- **Safari**：⌘⇧\ 是「顯示所有分頁」，會撞到開合側欄。
- **Firefox** 的 Ctrl+Shift+J（macOS 是 ⌘⇧J）是[瀏覽器主控台](https://firefox-source-docs.mozilla.org/devtools-user/browser_console/)，會撞到「在目錄樹中顯示」。沒有實測網頁攔不攔得到；攔不到就從命令面板執行。
- **「今天」的 ⌘⇧D／Ctrl+Shift+D**：Firefox 用它[將所有分頁加入書籤](https://support.mozilla.org/en-US/kb/keyboard-shortcuts-perform-firefox-tasks-quickly)，Safari 用 ⌘⇧D [加入閱讀列表](https://support.apple.com/en-tm/guide/safari/cpsh003)。兩個都沒有實測網頁攔不攔得到；攔不到就從側欄的「今天」或命令面板打開。

### Chrome 的 ⌘⇧D／Ctrl+Shift+D

Chrome 用這個鍵將所有分頁加入書籤。2026-12-24 在 Windows 和 macOS 的 Chrome 實測，網頁收得到它（[#490](https://github.com/yurenju/kushi/issues/490)）；它不在 Chromium 的 `kReservedCommandIds` 裡，所以 `preventDefault()` 擋得下來。代價是 Kushi 開著時，不能用這個鍵將所有分頁加入書籤。

### Chrome 的 ⌘⇧J／Ctrl+Shift+J

Chrome 用 Ctrl+Shift+J 打開開發人員工具，macOS 上用 ⌘⇧J 打開下載頁（[快速鍵說明](https://support.google.com/chrome/answer/157179?hl=en)）。兩個都不是 Chromium 保留的命令，推論網頁攔得到，還沒有在真的 Chrome 上實測（[#746](https://github.com/yurenju/kushi/issues/746)）。代價是開著檔案時不能用它們做原本的事；開發人員工具還有 F12。

### Edge 的 Ctrl+Shift+K

Edge 用 Ctrl+Shift+K [複製分頁](https://learn.microsoft.com/en-us/deployedge/edge-learnmore-configurable-edge-commands)。查到的資料都指出網頁攔得到它，所以不列在「不能用的鍵」：

- Chromium 只有少數命令不讓網頁先處理（`chrome/browser/ui/accelerator_table.cc` 的 `kReservedCommandIds`：開新分頁、關分頁、開新視窗等），複製分頁不在裡面。Edge 自己的程式碼沒有公開，這一點只能算推論。
- GitHub 的命令面板用過同一個鍵，Edge 的使用者[回報](https://github.com/orgs/community/discussions/7904)在 GitHub 的頁面上按下去就不再複製分頁。

代價是 Kushi 開著時，在 Edge 不能用這個鍵複製分頁。

### Edge 的 Ctrl+Shift+E 和 Ctrl+Shift+X

Edge 用 Ctrl+Shift+E 在側邊欄搜尋選取的文字，用 Ctrl+Shift+X 做[網頁選取](https://learn.microsoft.com/en-us/deployedge/edge-learnmore-configurable-edge-commands)。兩個都不是 Chromium 保留的命令，推論網頁攔得到，沒有實測。Chrome 的[快速鍵說明](https://support.google.com/chrome/answer/157179?hl=en)沒有這兩個鍵。代價是兩格以上時，在 Edge 不能用它們做原本的事。

切換窗格沒選的鍵：⌘⌥←→ 是 Chrome 在 macOS 的換分頁；命令鍵+1～9 是切換分頁。
