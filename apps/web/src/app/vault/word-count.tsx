import { useCallback, useEffect, useState } from "react";
import { t } from "../../lib/i18n/index.ts";
import { usePaneSelf } from "../panes/panes.tsx";
import { afterPaint } from "./after-paint.ts";
import type { Counted } from "./open-notes.ts";
import { useSaving } from "./saving-context.ts";
import { wordCountMessages } from "./word-count.messages.ts";

/**
 * How long the note in this pane (窗格) is, or what is selected of it, kept
 * current; undefined while there is none. Counted at most once a frame, after
 * what was typed or selected is on screen: neither waits for it.
 */
const useCounted = (): Counted | undefined => {
  const { openNotes } = useSaving();
  const { id } = usePaneSelf();
  const read = useCallback(() => openNotes.shownIn(id)?.inPane(id)?.counted(), [openNotes, id]);
  const [counted, setCounted] = useState(read);
  useEffect(() => {
    let gone = false;
    let waiting = false;
    const countSoon = () => {
      if (waiting) return;
      waiting = true;
      afterPaint(() => {
        waiting = false;
        if (!gone) setCounted(read());
      });
    };
    countSoon();
    const unsubscribe = openNotes.subscribe(countSoon);
    document.addEventListener("selectionchange", countSoon);
    return () => {
      gone = true;
      unsubscribe();
      document.removeEventListener("selectionchange", countSoon);
    };
  }, [openNotes, read]);
  return counted;
};

const wordsText = ({ selected, words }: Counted): string =>
  t(wordCountMessages[selected ? "wordsSelected" : "words"], { count: words });

/**
 * 字數, in the bottom right corner of the pane in use on a computer (AppShell
 * in docs/design-system.md): fades out with the top bar, but not while text is
 * selected, and is not there for a note with no words.
 */
export const WordCount = (props: { readonly immersed: boolean }) => {
  const counted = useCounted();
  if (counted === undefined || (counted.words === 0 && !counted.selected)) return null;
  return (
    <p className="word-count" data-immersed={props.immersed && !counted.selected}>
      {wordsText(counted)}
    </p>
  );
};

/** 字數 and 字元數, on top of the note's ⋯. */
export const NoteLength = () => {
  const counted = useCounted();
  return (
    counted !== undefined &&
    t(wordCountMessages.both, {
      words: wordsText(counted),
      characters: t(wordCountMessages.characters, { count: counted.characters }),
    })
  );
};
