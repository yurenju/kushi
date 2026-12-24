import { gen, type Result } from "../../lib/result/index.ts";
import { type ParseSettingsError, parseSettingsFile } from "./settings-file.ts";

/**
 * Merges the texts of two settings files (`Merger`): the whole of the one
 * changed later. Of two changed at the same moment, the one whose text
 * sorts last: nothing tells which is newer, but every device has the same.
 */
export const mergeSettingsTexts = (
  theirs: string,
  ours: string,
): Result<string, ParseSettingsError> =>
  gen(function* () {
    const there = Date.parse((yield* parseSettingsFile(theirs)).changedAt);
    const here = Date.parse((yield* parseSettingsFile(ours)).changedAt);
    if (there !== here) return there > here ? theirs : ours;
    return theirs > ours ? theirs : ours;
  });
