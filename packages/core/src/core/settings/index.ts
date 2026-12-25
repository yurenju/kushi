export { mergeSettingsTexts } from "./merge.ts";
export {
  changeDailyNotesFolder,
  changeDailyNotesSubfolders,
  changeDailyNotesTemplate,
  changeTaskFoldersFolder,
  changeTaskFoldersTemplate,
  emptySettingsFile,
  folderAtPlace,
  type FolderPlace,
  followMoves,
  type Moved,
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
