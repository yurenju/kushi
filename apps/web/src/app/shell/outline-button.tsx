import { useRef, useState } from "react";
import { nameOf, type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import type { NoteOutline } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { OutlineIcon } from "../icons.tsx";
import { usePaneId } from "../panes/panes.tsx";
import { useTitlesNow } from "../vault/note-titles.ts";
import { useSaving } from "../vault/saving-context.ts";
import { BottomSheet } from "./bottom-sheet.tsx";
import { phoneBarMessages } from "./phone-bar.messages.ts";
import "../styles/outline.css";

/** Deeper than this, a heading has no more room to be further in. */
const DEEPEST = 4;

/**
 * 大綱 (docs/design-system.md): a Bottom Sheet with the headings of the note
 * at `file`, the one being read marked. A tap on one goes there.
 */
export const OutlineButton = (props: { readonly file: NotePath | undefined }) => {
  const { file } = props;
  const pane = usePaneId();
  const { openNotes } = useSaving();
  const titles = useTitlesNow();
  const button = useRef<HTMLButtonElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  /** As the note was when it was opened; undefined while it is closed. */
  const [opened, setOpened] = useState<NoteOutline>();
  const inPane = () => (file === undefined ? undefined : openNotes.get(file)?.inPane(pane));
  return (
    <>
      <button
        ref={button}
        type="button"
        className="phone-bar-button"
        aria-haspopup="dialog"
        aria-expanded={opened !== undefined}
        onClick={() => setOpened(inPane()?.outline())}
      >
        <OutlineIcon />
        {t(phoneBarMessages.outline)}
      </button>
      {opened !== undefined && file !== undefined && (
        <BottomSheet
          label={t(phoneBarMessages.outline)}
          title={titles.of(file) ?? withoutNoteExtension(nameOf(file))}
          opener={button}
          focusOn={() => current.current}
          onClose={() => setOpened(undefined)}
        >
          {(close) =>
            opened.headings.length === 0 ? (
              <p className="outline-none">{t(phoneBarMessages.noHeadings)}</p>
            ) : (
              <ul className="outline">
                {opened.headings.map((heading) => {
                  const isCurrent = heading === opened.current;
                  return (
                    <li key={heading.line}>
                      <button
                        ref={isCurrent ? current : undefined}
                        type="button"
                        className="menu-item"
                        data-depth={Math.min(heading.depth, DEEPEST)}
                        aria-current={isCurrent ? "location" : undefined}
                        onClick={() => {
                          close();
                          inPane()?.showHeading(heading.line);
                        }}
                      >
                        {heading.title === "" ? t(phoneBarMessages.untitledHeading) : heading.title}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          }
        </BottomSheet>
      )}
    </>
  );
};
