# Kushi

Kushi 是一個人用的知識整理系統，最終把筆記、任務、行事曆與發布放在同一個地方。目前只收第一個里程碑（M1）會用到的詞，之後的功能做到時再加。

## 筆記庫

**筆記 / Note**:
筆記庫裡的一個 Markdown 檔案，是 Kushi 最基本的知識單位。
_Avoid_: 頁面、文件、Page

**筆記庫 / Vault**:
裝著所有筆記的一個目錄，裡面的檔案是唯一的真實來源；和 Obsidian 的筆記庫是同一個東西，可以同時用兩邊打開。
_Avoid_: 資料庫、Workspace、Library

**目錄 / Folder**:
筆記庫裡的一層資料夾，只是筆記存放的位置，不代表分類。
_Avoid_: 集合、Collection、分類

**本機模式 / Local Mode**:
把電腦上的一個目錄直接當成筆記庫打開。

**遠端模式 / Remote Mode**:
透過轉接器讀寫放在網路服務上的筆記庫，不必另外用同步工具。讀過的內容有本機快取，離線時也能編輯，恢復連線後再把變更同步回去。

**轉接器 / Adapter**:
讓 Kushi 讀寫某一種儲存位置的元件。本機目錄是第一個，wspc drive 是第一個遠端的。
_Avoid_: 同步服務、Connector、Plugin

## 寫作畫面

**即時渲染 / Live Rendering**:
編輯時就看到排版後的樣子，移動游標時版面的跳動減到最少；Markdown 符號要不要顯示、怎麼顯示，依情況決定。
_Avoid_: 即時預覽、Live Preview（Obsidian 的做法，游標一進入符號就展開，版面會跳）

**沉浸 / Immersion**:
寫作時忘了自己在用工具、眼前只剩正在成形的句子的狀態。收起側欄後開始打字就進入沉浸，介面淡出，只剩文字欄。
_Avoid_: 專注模式、Zen mode、Focus mode

**焦點淡化 / Focus Dimming**:
寫作畫面的選項：游標所在的句子或段落維持原色，其他文字調淡但仍讀得到。
_Avoid_: Focus Mode、專注模式

**打字機捲動 / Typewriter Scrolling**:
寫作畫面的選項：輸入時讓游標所在的行停在可見區域中央。和焦點淡化是兩個獨立的開關。
_Avoid_: 打字機模式、Typewriter Mode
