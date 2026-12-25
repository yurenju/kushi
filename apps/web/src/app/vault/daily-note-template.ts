import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { openForEditing } from "@kushi/core/core/saving/index.ts";
import { nfc, type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { useNotices } from "../notice/notices.ts";
import { useSettingsShown } from "../settings/vault-settings.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { dailyNotesMessages } from "./daily-notes.messages.ts";

/** What came of reading the note at `path` as the template. */
type TemplateRead = {
  readonly path: NotePath;
  /** The version listed then, and which time of asking it was: with either changed, it is read again. */
  readonly version: string | undefined;
  readonly asked: number;
  readonly found:
    | { readonly _tag: "Text"; readonly text: string }
    | { readonly _tag: "Missing" }
    | { readonly _tag: "Unreadable" };
};

const NOT_READ = "template-not-read";

/**
 * The text of the template (範本) new daily notes start from, read while
 * `wanted`, and again whenever its file changes: empty when there is none,
 * and when it cannot be read, which a notice says for as long as the page is
 * on screen. Undefined until that is known.
 */
export const useDailyNoteTemplate = (
  wanted: boolean,
  /** Whether the page has a note it did not make, which a missing template says nothing of. */
  found: boolean,
): string | undefined => {
  const vault = useVault();
  const notices = useNotices();
  const { template: set } = useSettingsShown();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  // As the vault writes it, which may be another way than the settings do.
  const file =
    wanted && set !== undefined ? files?.find(({ path }) => nfc(path) === nfc(set)) : undefined;
  const path = file?.path ?? set;
  const version = file?.version?.token;
  const [read, setRead] = useState<TemplateRead | undefined>(undefined);
  /** Counts the times it was asked to be read again. */
  const [asked, setAsked] = useState(0);
  const again = useCallback(() => setAsked((times) => times + 1), []);

  useEffect(() => {
    if (!wanted || path === undefined) return undefined;
    let live = true;
    void vault.readNote(path).then((result) => {
      if (!live) return;
      const came = match(result, {
        Ok: ({ value }): TemplateRead["found"] => ({
          _tag: "Text",
          text: openForEditing(path, value).text,
        }),
        Err: ({ error }): TemplateRead["found"] => ({
          _tag: error._tag === "FileNotFound" ? "Missing" : "Unreadable",
        }),
      });
      setRead({ path, version, asked, found: came });
    });
    return () => {
      live = false;
    };
  }, [vault, wanted, path, version, asked]);

  const known = read !== undefined && read.path === path ? read : undefined;
  const problem = known === undefined || known.found._tag === "Text" || found ? undefined : known;
  useEffect(() => {
    if (problem === undefined) return undefined;
    const missing = problem.found._tag === "Missing";
    notices.show({
      key: NOT_READ,
      tone: "warn",
      text: t(missing ? dailyNotesMessages.templateNotFound : dailyNotesMessages.templateNotRead, {
        template: withoutNoteExtension(problem.path),
      }),
      actions: [
        ...(missing ? [] : [{ label: t(commonMessages.tryAgain), run: again }]),
        { label: t(commonMessages.close), run: () => notices.dismiss(NOT_READ) },
      ],
    });
    return () => notices.dismiss(NOT_READ);
  }, [notices, problem, again]);

  if (path === undefined) return "";
  if (known === undefined) return undefined;
  return known.found._tag === "Text" ? known.found.text : "";
};
