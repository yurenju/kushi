/**
 * The commands run from the command palette, for it to list the frequent
 * ones (常用的命令) first. Kept in localStorage for the whole device, not per
 * vault: the commands are the app's. Without storage they are only not
 * remembered.
 */
import {
  type CommandName,
  frequentCommands,
  parseCommandRuns,
  ranCommand,
} from "@kushi/core/core/keyboard/index.ts";
import { readJsonSetting, writeSetting } from "../storage/local-settings.ts";

const STORAGE_KEY = "kushi-command-runs";

const storedRuns = () => parseCommandRuns(readJsonSetting(STORAGE_KEY));

/** The frequent commands now, the most frequent first. */
export const storedFrequentCommands = (): readonly CommandName[] => frequentCommands(storedRuns());

/** `command` was chosen in the command palette. Added to what is stored now, as another window may have run some since. */
export const storeCommandRun = (command: CommandName): void =>
  writeSetting(STORAGE_KEY, JSON.stringify(ranCommand(storedRuns(), command)));
