// The icon before each command of a menu in the phone layout's Bottom Sheet
// (Icons and Menu in docs/design-system.md): lines in the text's colour, 20px,
// not read out, as the name after it says the same.

const Lines = (props: { readonly d: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d={props.d} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A pencil: 改名. */
export const RenameIcon = () => <Lines d="M10.5 3 13 5.5 5.5 13H3v-2.5z" />;

/** A sheet of paper: 改檔名…. */
export const FileIcon = () => <Lines d="M12.5 14h-9V2H9l3.5 3.5zM9 2v3.5h3.5" />;

/** Into a folder: 搬移到…. */
export const MoveIcon = () => <Lines d="M2.5 12.5v-9h4L8 5.5h5.5v7zM6 9h4M8.5 7.5 10 9l-1.5 1.5" />;

/** A printer: 列印…. */
export const PrintIcon = () => <Lines d="M4.5 6V2.5h7V6M4.5 11.5h-2V6h11v5.5h-2M4.5 9.5h7v4h-7z" />;

/** A globe: 發布…, and what is published. */
export const PublishIcon = () => (
  <Lines d="M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2M2 8h12M8 2c-4.5 4-4.5 8 0 12M8 2c4.5 4 4.5 8 0 12" />
);

/** The same globe, struck out: 取消發布…. */
export const UnpublishIcon = () => (
  <Lines d="M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2M2 8h12M8 2c-4.5 4-4.5 8 0 12M8 2c4.5 4 4.5 8 0 12M2 2l12 12" />
);

/** Two sheets of paper, one over the other: 複製網址. */
export const CopyIcon = () => <Lines d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" />;

/** A bin: 刪除. */
export const DeleteIcon = () => <Lines d="M3 4.5h10M6 4.5v-2h4v2M4.5 4.5l.5 9h6l.5-9" />;

/** Two panes side by side: 向右分割. */
export const SplitIcon = () => <Lines d="M2.5 3h11v10h-11zM8 3v10" />;

/** Two chevrons, to each other: 全部收合. */
export const FoldAllIcon = () => <Lines d="M4.5 2.5 8 6l3.5-3.5M4.5 13.5 8 10l3.5 3.5" />;

/** Two chevrons, from each other: 全部展開. */
export const UnfoldAllIcon = () => <Lines d="M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5l3.5-3.5" />;

/** A clock: 活動紀錄. */
export const ActivityIcon = () => (
  <Lines d="M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0zM8 5v3l2 1.5" />
);

/** A page with lines, one struck out: 修改紀錄. */
export const HistoryIcon = () => <Lines d="M9.5 2H4v12h8V4.5zM9.5 2v2.5H12M6 7.5h4M6 10.5h2.5" />;

/** One way and the other: 切換筆記庫…. */
export const SwitchIcon = () => (
  <Lines d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13" />
);

/** A flag: 標記問題. */
export const FlagIcon = () => <Lines d="M4 13.5v-11h8L10 5.75 12 9H4" />;

/** Two sliders: 設定…. */
export const SettingsIcon = () => (
  <Lines d="M2.5 5h6M12 5h1.5M2.5 11H4M7.5 11h6M12 5a1.75 1.75 0 1 1-3.5 0A1.75 1.75 0 0 1 12 5zM7.5 11A1.75 1.75 0 1 1 4 11a1.75 1.75 0 0 1 3.5 0z" />
);

/** A sheet and ＋: 新增筆記. */
export const NewNoteIcon = () => (
  <Lines d="M12.5 7V5.5L9 2H3.5v12H7M9 2v3.5h3.5M11.5 9.5V14M9.25 11.75h4.5" />
);

/** A folder and ＋: 新增目錄. */
export const NewFolderIcon = () => (
  <Lines d="M14 7.5v-2H7.5L6 3.5H2v9h5M11.5 9v4.5M9.25 11.25h4.5" />
);

/** In through a door: opening a vault. */
export const OpenIcon = () => <Lines d="M9 3h4v10H9M2.5 8H9M6.5 5.5 9 8l-2.5 2.5" />;

/** Down onto this device: 離線存取…. */
export const CloseIcon = () => <Lines d="m4 4 8 8M12 4l-8 8" />;
export const OfflineIcon = () => <Lines d="M8 2.5v7M5 7l3 3 3-3M3 13h10" />;

/** A task's box with a dash: 標成已取消. */
export const CancelTaskIcon = () => <Lines d="M2.5 2.5h11v11h-11zM5.5 8h5" />;

/** A task's box, empty: 改回未完成. */
export const ReopenTaskIcon = () => <Lines d="M2.5 2.5h11v11h-11z" />;

/** A task's box with a check: 變回勾選框. */
export const CheckboxIcon = () => <Lines d="M2.5 2.5h11v11h-11zM5.5 8l2 2L11 6" />;

/** A check mark: this is fine. */
export const CheckIcon = () => <Lines d="M3 8.5 6.5 12 13 4.5" />;

/** Down and in, as a subtask is listed: 移到…底下. */
export const MoveUnderIcon = () => <Lines d="M3.5 3v6.5H12M9.5 7 12 9.5 9.5 12" />;

/** A folder with a ＋ in it: 連結目錄…. */
export const LinkFolderIcon = () => <Lines d="M2 12.5v-9h4L7.5 5.5H14v7zM8 7.25v3.5M6.25 9h3.5" />;

/** A folder with a － in it: 取消連結目錄. */
export const UnlinkFolderIcon = () => <Lines d="M2 12.5v-9h4L7.5 5.5H14v7zM6.25 9h3.5" />;

/** Seven days side by side: 一週. */
export const WeekIcon = () => <Lines d="M2 4.5h12v7H2zM6 4.5v7M10 4.5v7" />;

/** The weeks of a month: 一個月. */
export const MonthIcon = () => (
  <Lines d="M2.5 3h11v10.5h-11zM2.5 6.5h11M2.5 10h11M6.2 6.5v7M9.8 6.5v7" />
);

/** A task's box and ＋: 新增任務. */
export const NewTaskIcon = () => (
  <Lines d="M13.5 7V2.5h-11v11H7M5.5 7.5 7 9l3-3.5M11.5 9.5V14M9.25 11.75h4.5" />
);

/** Lines of text, a word of two of them marked: 標出重複的字詞. */
export const RepeatedWordsIcon = () => (
  <Lines d="M2.5 3h11M2.5 13h11M2.5 6h4v4h-4zM9.5 6h4v4h-4z" />
);

/** ›_, as where commands are typed: 命令面板. */
export const CommandsIcon = () => <Lines d="M3 4.5 6.5 8 3 11.5M8 12h5" />;

/** Half of it dark: 深色. */
export const ThemeIcon = () => <Lines d="M8 2.5a5.5 5.5 0 1 0 0 11zM8 2.5a5.5 5.5 0 1 1 0 11z" />;

/** An i in a circle: 版本. */
export const VersionIcon = () => (
  <Lines d="M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0zM8 7.5V11M8 5v.1" />
);
