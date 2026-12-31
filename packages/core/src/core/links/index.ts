export {
  createLinkSearch,
  type LinkSearch,
  type LinkSuggestion,
  type ModifiedTimes,
  otherFileNameOf,
  SUGGESTION_LIMIT,
} from "./link-search.ts";
export {
  type LinkedFiles,
  markdownDestinationPath,
  percentDecoded,
  resolveLink,
  resolveMarkdownDestination,
  withComing,
} from "./link-resolve.ts";
export { linkTextOf, linkTextToComing, sharesName } from "./link-text.ts";
export { type MarkedPiece, markedPieces, type MatchRange, matchRangesOf } from "./match-ranges.ts";
export { createNameSearch, type NamedFound, type NameSearch } from "./name-search.ts";
export { searchKey, searchTermsOf } from "./search-key.ts";
export {
  type LinkName,
  type LinkNameSource,
  type LinkTarget,
  filesAfterMoves,
  hasNoteNamed,
  linkedFilesOfPaths,
  type Titles,
  type VaultFiles,
  vaultFilesOf,
  vaultFilesOfPaths,
  withTitles,
} from "./vault-files.ts";
