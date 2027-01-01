export { mergeSettingsTexts } from "./merge.ts";
export {
  changeDailyNotesFolder,
  changeDailyNotesSubfolders,
  changeDailyNotesTemplate,
  changeMaxEdge,
  changePublishing,
  changeTaskFoldersFolder,
  changeTaskFoldersTemplate,
  changeWeekStartsOn,
  emptySettingsFile,
  folderAtPlace,
  type FolderPlace,
  followMoves,
  type SettingsFile,
  VAULT_TOP,
} from "./settings.ts";
export {
  NewerSettingsFile,
  type ParseSettingsError,
  parseSettingsFile,
  settingsPath,
  UnreadableSettingsFile,
  writeSettingsFile,
} from "./settings-file.ts";
