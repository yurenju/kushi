export { mergeSettingsTexts } from "./merge.ts";
export {
  changeDailyNotesFolder,
  changeDailyNotesSubfolders,
  changeDailyNotesTemplate,
  changeTaskFoldersFolder,
  changeTaskFoldersTemplate,
  emptySettingsFile,
  followMoves,
  type Moved,
  type SettingsFile,
} from "./settings.ts";
export {
  NewerSettingsFile,
  type ParseSettingsError,
  parseSettingsFile,
  settingsPath,
  UnreadableSettingsFile,
  writeSettingsFile,
} from "./settings-file.ts";
