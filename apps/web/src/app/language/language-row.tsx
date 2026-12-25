import { useRouteContext } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { isLanguage, type Language, LANGUAGES, languages } from "@kushi/core/lib/i18n/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { Row } from "../settings/setting-rows.tsx";
import { DialogWarning, useModalDialog } from "../shell/dialog.tsx";
import { useImportProgress } from "../vault/import-progress.ts";
import { useSaving } from "../vault/saving-context.ts";
import { changeLanguage, type LanguageNotChanged } from "./change-language.ts";
import {
  type LanguageChoice,
  languageChoice,
  languageOf,
  storeLanguageChoice,
} from "./language.ts";
import { languageMessages } from "./language.messages.ts";

/** What there is to choose, 跟隨瀏覽器 first. */
const CHOICES: readonly LanguageChoice[] = ["browser", ...languages];

/** A language by its own name, read out in it; 跟隨瀏覽器 in the interface's. */
const ChoiceName = (props: { readonly choice: LanguageChoice }) =>
  isLanguage(props.choice) ? (
    <span lang={props.choice}>{LANGUAGES[props.choice]}</span>
  ) : (
    t(languageMessages.followBrowser)
  );

/**
 * 語言 on the settings page: the language of the interface on this device,
 * changed in a dialog, since each change loads the page again. That would
 * end an import (匯入), so not while one runs.
 */
export const LanguageRow = () => {
  const importing = useImportProgress() !== undefined;
  const [asking, setAsking] = useState(false);
  const ids = useId();
  return (
    <Row
      name={t(languageMessages.name)}
      nameId={`${ids}-name`}
      {...(importing ? { description: t(languageMessages.importing) } : {})}
    >
      <button
        type="button"
        className="settings-box"
        disabled={importing}
        aria-haspopup="dialog"
        aria-labelledby={`${ids}-name ${ids}-value ${ids}-change`}
        onClick={() => setAsking(true)}
      >
        <span id={`${ids}-value`}>
          <ChoiceName choice={languageChoice()} />
        </span>
        <span id={`${ids}-change`} className="settings-box-action">
          {t(commonMessages.change)}
        </span>
      </button>
      {asking && <LanguageDialog onClose={() => setAsking(false)} />}
    </Row>
  );
};

/** Why the language is as it was. */
const whyNotChanged = (error: LanguageNotChanged, wanted: Language): string => {
  const language = LANGUAGES[wanted];
  return match(error, {
    TranslationsUnreachable: () => t(languageMessages.unreachable, { language }),
    TranslationsGone: () => t(languageMessages.gone, { language }),
    ChangesNotSaved: () => t(languageMessages.notSaved),
  });
};

/**
 * Chooses the language (the options of Dialog in docs/design-system.md). 套用
 * downloads it and loads the page again; when it cannot be had, the dialog
 * says why and stays, to try again. Closing it calls the download off. It
 * opens as it mounts; unmount it once it closes.
 */
const LanguageDialog = (props: { readonly onClose: () => void }) => {
  const { reload } = useRouteContext({ from: "__root__" });
  const { autosaves } = useSaving();
  const { dialog } = useModalDialog();
  const ids = useId();
  const [chosen, setChosen] = useState(languageChoice);
  const [step, setStep] = useState<"asking" | "downloading" | { readonly problem: string }>(
    "asking",
  );
  const calledOff = useRef<AbortController>(undefined);
  useEffect(() => () => calledOff.current?.abort(), []);
  const isBusy = step === "downloading";

  const apply = async () => {
    // The page is in it already: only what is remembered may be another.
    if (languageOf(chosen) === t.language()) {
      storeLanguageChoice(chosen);
      dialog.current?.close();
      return;
    }
    const controller = new AbortController();
    calledOff.current = controller;
    setStep("downloading");
    const changed = await changeLanguage(chosen, { autosaves, reload, signal: controller.signal });
    if (changed._tag === "Err" && !controller.signal.aborted) {
      setStep({ problem: whyNotChanged(changed.error, languageOf(chosen)) });
    }
  };

  return (
    <dialog
      ref={dialog}
      className="dialog options-dialog"
      aria-labelledby={`${ids}-title`}
      closedby="any"
      onClose={props.onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <h1 id={`${ids}-title`} className="dialog-title">
          {t(languageMessages.question)}
        </h1>
        <div role="status">
          {typeof step === "object" && <DialogWarning>{step.problem}</DialogWarning>}
        </div>
        <fieldset className="dialog-options" disabled={isBusy}>
          {CHOICES.map((choice) => (
            <label key={choice} className="dialog-option">
              <input
                type="radio"
                name={`${ids}-language`}
                value={choice}
                checked={choice === chosen}
                aria-describedby={choice === "browser" ? `${ids}-browser` : undefined}
                onChange={() => {
                  setChosen(choice);
                  setStep("asking");
                }}
              />
              <span className="dialog-option-text">
                <span className="dialog-option-label">
                  <ChoiceName choice={choice} />
                </span>
                {choice === "browser" && (
                  <span id={`${ids}-browser`} className="dialog-option-description">
                    {t(languageMessages.followBrowserAbout, {
                      language: LANGUAGES[languageOf("browser")],
                    })}
                  </span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            {t(commonMessages.cancel)}
          </button>
          <button type="submit" className="button" disabled={isBusy}>
            {t(isBusy ? languageMessages.downloading : languageMessages.apply)}
          </button>
        </div>
      </form>
    </dialog>
  );
};
