import { useEffect, useSyncExternalStore } from "react";
import { useSeenToGo } from "../shell/floating-motion.ts";
import type { Notice, Notices } from "./notices.ts";
import { noticeMessages } from "./notice.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** Icons in docs/design-system.md: 16px, 1.5 stroke, round caps, the text's colour. */
const NoticeIcon = ({ tone }: { readonly tone: Notice["tone"] }) => (
  <svg
    className="notice-icon"
    viewBox="0 0 16 16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
  >
    <circle cx="8" cy="8" r="6.25" />
    {tone === "info" ? <path d="M8 7.25v3.5M8 5.1v.05" /> : <path d="M8 4.75v3.75M8 10.9v.05" />}
  </svg>
);

const NoticeText = ({ text }: { readonly text: Notice["text"] }) =>
  typeof text === "string"
    ? text
    : text.write((name) => (
        <button type="button" className="notice-note" onClick={text.open}>
          {name}
        </button>
      ));

/**
 * Where notices show (Notice in docs/design-system.md): the bottom right,
 * outside the text column. The status region is always in the page, so a
 * screen reader announces each notice as it comes, and nothing in it takes
 * focus. While `immersed`, only `warn` and `danger` notices show; an `info` notice
 * that came meanwhile shows once immersion ends.
 */
export const NoticeArea = (props: { readonly notices: Notices; readonly immersed: boolean }) => {
  const { notices, immersed } = props;
  useEffect(() => notices.hold(immersed), [notices, immersed]);
  return <NoticeList notices={notices} immersed={immersed} />;
};

/**
 * The notices, for a modal dialog that stays open over the page for long
 * (任務的對話框): those of the page (`NoticeArea`) lie under it, where 復原 and
 * 再試一次 cannot be pressed. They are in the same place, over those.
 */
export const NoticesInDialog = (props: { readonly notices: Notices }) => (
  <NoticeList notices={props.notices} immersed={false} />
);

const NoticeList = (props: { readonly notices: Notices; readonly immersed: boolean }) => {
  const { notices, immersed } = props;
  const list = useSyncExternalStore(notices.subscribe, notices.list);
  const shown = immersed ? list.filter((notice) => notice.tone !== "info") : list;
  return (
    <div role="status" aria-label={t(noticeMessages.label)} className="notice-area">
      {shown.map((notice) => (
        <NoticeItem key={notice.key} notice={notice} use={notices.use} />
      ))}
    </div>
  );
};

const NoticeItem = (props: { readonly notice: Notice; readonly use: Notices["use"] }) => {
  const { notice } = props;
  const seenToGo = useSeenToGo();
  return (
    <div
      ref={seenToGo}
      className="notice"
      data-tone={notice.tone}
      onMouseEnter={() => props.use(notice.key, true)}
      onMouseLeave={({ currentTarget }) =>
        props.use(notice.key, currentTarget.contains(document.activeElement))
      }
      onFocus={() => props.use(notice.key, true)}
      onBlur={({ currentTarget }) => props.use(notice.key, currentTarget.matches(":hover"))}
    >
      <NoticeIcon tone={notice.tone} />
      <p className="notice-text">
        <NoticeText text={notice.text} />
      </p>
      {notice.notes !== undefined && notice.notes.length > 0 && (
        <ul className="notice-notes">
          {notice.notes.map((note) => (
            <li key={note.label}>
              <button type="button" className="notice-note" onClick={note.run}>
                {note.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice.lines !== undefined && notice.lines.length > 0 && (
        <ul className="notice-lines">
          {notice.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {notice.actions !== undefined && notice.actions.length > 0 && (
        <div className="notice-actions">
          {notice.actions.map((action) => (
            <button key={action.label} type="button" className="button" onClick={action.run}>
              {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
