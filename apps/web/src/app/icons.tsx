// Icons used in more than one part of the app (Icons in docs/design-system.md).

/** ⋯: three dots, 16px, in the text colour (Icons in docs/design-system.md). */
export const MoreIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
    <circle cx="3.5" cy="8" r="1.25" />
    <circle cx="8" cy="8" r="1.25" />
    <circle cx="12.5" cy="8" r="1.25" />
  </svg>
);

/** ✕: two lines crossed, 16px (Icons in docs/design-system.md). */
export const CloseIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="m4 4 8 8M12 4l-8 8" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** Three lines of text, the last a short one, 14px: a task has a description (Icons in docs/design-system.md). */
export const DescriptionIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M3 5h10M3 8h10M3 11h6" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** A magnifying glass, 14px in the sidebar, larger in the phone layout (Icons in docs/design-system.md). */
export const SearchIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <circle cx="7" cy="7" r="4.25" strokeWidth="1.5" />
    <path d="m10.25 10.25 3.25 3.25" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** What is in a task's box, by its status; an open one's is empty. */
const IN_TASK_BOX = { open: undefined, done: "m5.5 8 2 2L11 6", cancelled: "M5.5 8h5" } as const;

/** A task's box: empty, with a check once it is done, a dash once it is cancelled, 14px (Icons in docs/design-system.md). */
export const TaskBoxIcon = (props: { readonly status: keyof typeof IN_TASK_BOX }) => {
  const mark = IN_TASK_BOX[props.status];
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" strokeWidth="1.5" />
      {mark !== undefined && (
        <path d={mark} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
};

/** A box with a check in it: tasks (任務), 14px in the sidebar (Icons in docs/design-system.md). */
export const TasksIcon = () => <TaskBoxIcon status="done" />;

/** A pin on a map: where an event is, 16px (Icons in docs/design-system.md). */
export const PinIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="M8 14s4.5-4 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 10 8 14 8 14z"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <circle cx="8" cy="6.5" r="1.25" strokeWidth="1.5" />
  </svg>
);

/** A calendar: the day of a new task, 14px (Icons in docs/design-system.md). */
export const CalendarIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" strokeWidth="1.5" />
    <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** ＋, 14px in the sidebar, larger in the phone layout (Icons in docs/design-system.md). */
export const PlusIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M8 3v10M3 8h10" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** A pencil: 編輯, at the bottom of a phone (Icons in docs/design-system.md). */
export const EditIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="M10.8 2.7a1.6 1.6 0 0 1 2.3 0l.2.2a1.6 1.6 0 0 1 0 2.3L5.9 12.6l-3.2.7.7-3.2zM9.6 3.9l2.5 2.5"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Lines under one another, the lower ones further in: 大綱, at the bottom of a phone (Icons in docs/design-system.md). */
export const OutlineIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M2.5 3.5h11M5 8h8.5M7.5 12.5h6" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

/** －, 14px, beside ＋ (Icons in docs/design-system.md). */
export const MinusIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M3 8h10" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

/** ‹, 14px in the sidebar, larger in the phone layout (Icons in docs/design-system.md). */
export const BackIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="M10 3.5 5.5 8l4.5 4.5"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** ↗, after a link that opens a page outside the app (Icons in docs/design-system.md). */
export const OpenOutsideIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="M4 12 12 4M5.5 4H12v6.5"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** A chevron pointing up, for going back to what is above. */
export const ChevronUpIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M4.5 9.5 8 6l3.5 3.5" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** ⌄: a chevron pointing down, 14px in the sidebar (Icons in docs/design-system.md). */
export const ChevronDownIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="M4.5 6.5 8 10l3.5-3.5"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** A folder: before its name in the phone layout, and for browsing them (Icons in docs/design-system.md). */
export const FolderIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M2 12.5v-9h4L7.5 5.5H14v7z" strokeWidth="1.25" strokeLinejoin="round" />
  </svg>
);

/** A sheet with its corner folded: a note set in the settings, 16px (Icons in docs/design-system.md). */
export const NoteIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M3.5 2H9l3.5 3.5V14h-9zM9 2v3.5h3.5" strokeWidth="1.25" strokeLinejoin="round" />
  </svg>
);

/** ›, before a folder in the file tree (turned down when it is open), and after the name of one that can be gone down into (Icons in docs/design-system.md). */
export const ChevronRightIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d="m6 3.5 4.5 4.5L6 12.5"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
