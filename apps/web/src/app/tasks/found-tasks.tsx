import {
  type AriaAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  back,
  type Day,
  type Going,
  goLeft,
  goRight,
  levels,
  type Look,
  type LookedAt,
  type LookingAround,
  openOrClose,
  rowsIn,
  settled,
  showsAdding,
  step,
  type Task,
  taskName,
  tasksForDay,
  unfolded,
  up,
} from "@kushi/core/core/tasks/index.ts";
import { dateLabel, dayLabel } from "../days/day-text.ts";
import { BackIcon, ChevronRightIcon, PlusIcon } from "../icons.tsx";
import { type Notices, useNotices } from "../notice/notices.ts";
import { onPlaceChange, placeBeside, type Side } from "../shell/beside-box.ts";
import { Marked } from "../shell/marked.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { rich, t } from "../../lib/i18n/index.ts";
import { moveFoundTasks, settleFoundTasks } from "./found-tasks-motion.ts";
import { foundTasksMessages } from "./found-tasks.messages.ts";
import { sayWithUndo } from "./say-with-undo.ts";
import { focusOnTasks } from "./task-focus.ts";
import { type TaskStore, useTasks, useTaskStore } from "./task-store.ts";
import { tasksMessages } from "./tasks.messages.ts";
import "../styles/found-tasks.css";

/** The day a box adds tasks to, for one that offers the tasks there are already as well. */
export type DayToFill = {
  readonly day: Day;
  readonly today: Day;
  /** Goes to a task in the list of the day. */
  readonly onGoTo: (task: Task) => void;
};

/** What scrolls in the list. */
const SCROLLER = ".found-tasks-page:not([data-leaving]) > ul";

/** Of all tasks put on a day this way: several in a row would cover a phone's screen. */
const PLANNED = "task-planned";

/** Puts `task` on the day, and says which, and where it was. False when the tasks cannot be changed. */
const plan = (
  store: TaskStore,
  notices: Notices,
  { id, day: before, ...task }: Task,
  { day, today }: DayToFill,
  box: RefObject<HTMLInputElement | null>,
): boolean => {
  if (!store.change(id, { day })) return false;
  const title = taskName(task);
  const was = before === null ? undefined : dateLabel(before, today);
  const on = dateLabel(day, today);
  const text =
    day === today
      ? was === undefined
        ? t(foundTasksMessages.plannedToday, { title })
        : t(foundTasksMessages.plannedTodayFrom, { title, before: was })
      : was === undefined
        ? t(foundTasksMessages.plannedOn, { title, day: on })
        : t(foundTasksMessages.plannedOnFrom, { title, day: on, before: was });
  sayWithUndo(notices, {
    key: PLANNED,
    text,
    title,
    bringBack: () => {
      const now = store.getSnapshot().file.tasks.find((one) => one.id === id);
      // Put on another day since: it stays there.
      return now?.day !== day || store.change(id, { day: before });
    },
    onUndone: () => focusOnTasks(box.current === null ? [] : [box.current]),
  });
  return true;
};

/** What is looked for, and where in what was found, undefined at first; `isOpen` until Esc, or the person goes elsewhere. */
type LookedFor = {
  readonly query: string;
  readonly isOpen: boolean;
  readonly at: LookingAround | undefined;
};

/** What `useFoundTasks` looks for, not before something is typed though `startsWith` may be there; `lookFor` is told of what is in the box, but while an input method is composing. */
export const useLookedFor = (startsWith: string) => {
  const [lookedFor, setLookedFor] = useState<LookedFor>({
    query: startsWith,
    isOpen: false,
    at: undefined,
  });
  const lookFor = (query: string) => setLookedFor({ query, isOpen: true, at: undefined });
  return { lookedFor, setLookedFor, lookFor };
};

/**
 * Finding existing tasks by what is typed in `box` as a new one, to put one
 * of them on the day (`fills`) instead (DailyTasks in docs/design-system.md).
 * What is typed stays the first choice, so Enter adds it. `onKey`, called
 * before the box does anything with a key, tells whether it took it.
 * `boxProps` go on the box, `list` after it. Nothing of it without `fills`.
 */
export const useFoundTasks = (
  box: RefObject<HTMLInputElement | null>,
  fills: DayToFill | undefined,
  { lookedFor, setLookedFor, lookFor }: ReturnType<typeof useLookedFor>,
  {
    isHidden,
    onClear,
    onAdd,
  }: {
    /** Whether another list is at the box now. */
    readonly isHidden: boolean;
    /** Empties the box, once what was typed is not to be added. */
    readonly onClear: () => void;
    /** Adds what is typed. */
    readonly onAdd: () => void;
  },
): {
  readonly boxProps: AriaAttributes & {
    readonly role?: "combobox";
    readonly onBlur?: () => void;
    readonly onClick?: () => void;
  };
  readonly onKey: (event: KeyboardEvent) => boolean;
  readonly list: ReactNode;
} => {
  const { file } = useTasks();
  const store = useTaskStore();
  const notices = useNotices();
  const phone = usePhoneLayout();
  const start = phone ? levels : unfolded;
  const { query, isOpen } = lookedFor;
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const isLooking = fills !== undefined && isOpen && !isHidden && query.trim() !== "";
  const { day = "", today = "" } = fills ?? {};
  const all = useMemo(
    () => (isLooking ? tasksForDay(file, day, today) : undefined),
    [isLooking, file, day, today],
  );
  const look = useMemo(() => all && { all, found: all.search(query) }, [all, query]);

  if (fills === undefined) return { boxProps: {}, onKey: () => false, list: null };

  const close = () => setLookedFor((last) => ({ ...last, isOpen: false, at: undefined }));
  const reopen = () => {
    if (!isOpen && box.current !== null) lookFor(box.current.value);
  };
  const isShown = look !== undefined && look.found.length > 0;
  const boxProps = {
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-expanded": isShown,
    onBlur: () => {
      // Another window has the focus: it comes back to the box.
      if (document.activeElement !== box.current) close();
    },
    onClick: reopen,
  } as const;
  if (!isShown) {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" || isOpen || query.trim() === "") return false;
      event.preventDefault();
      reopen();
      return true;
    };
    return { boxProps, onKey, list: null };
  }

  const at = settled(look, lookedFor.at?._tag === start._tag ? lookedFor.at : start);
  const scroller = () => list.current?.querySelector(SCROLLER);
  const go = ({ to, by }: Going) => {
    if (by === undefined) return;
    const change = () => {
      flushSync(() => setLookedFor((last) => ({ ...last, at: to })));
      const left = by === "close" && at._tag === "Levels" ? at.before.at(-1) : undefined;
      if (left !== undefined) scroller()?.scrollTo({ top: left.scrolled });
    };
    if (by === "stay") change();
    else moveFoundTasks(list.current, change, { way: by, slides: phone });
  };
  const scrolled = () => scroller()?.scrollTop ?? 0;
  const pick = (task: Task) => {
    if (look.all.isListed(task)) {
      flushSync(onClear);
      fills.onGoTo(task);
      return;
    }
    flushSync(() => {
      if (plan(store, notices, task, fills, box)) onClear();
    });
    // The list of the day is longer now, and may have pushed the box out of sight.
    box.current?.scrollIntoView({ block: "nearest" });
  };
  const onKey = (event: KeyboardEvent): boolean => {
    const isModified = event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;
    // Enter adds what is typed with them too, so it takes the chosen one with them as well.
    if (isModified && event.key !== "Enter") return false;
    const chosen = at.chosen === null ? undefined : look.all.get(at.chosen);
    const keys: Record<string, (() => void) | undefined> = {
      ArrowDown: () => go(step(look, at, 1)),
      ArrowUp: () => go(step(look, at, -1)),
      Escape: () => {
        const out = back(look, at);
        if (out.by === undefined) close();
        else go(out);
      },
      // While what is typed is chosen, they are the box's.
      ...(chosen && {
        ArrowRight: () => go(goRight(look, at, scrolled())),
        ArrowLeft: () => go(goLeft(look, at, scrolled())),
        Enter: () => pick(chosen),
      }),
    };
    const action = keys[event.key];
    if (action === undefined) return false;
    event.preventDefault();
    event.stopPropagation();
    action();
    return true;
  };
  return {
    boxProps: {
      ...boxProps,
      "aria-controls": id,
      "aria-activedescendant": optionId(id, at.chosen),
    },
    onKey,
    list: (
      <FoundTasks
        ref={list}
        id={id}
        box={box}
        look={look}
        at={at}
        query={query}
        fills={fills}
        onPick={pick}
        onAdd={onAdd}
        onOpenOrClose={(task) => go(openOrClose(look, at, task, scrolled()))}
        onUp={(task) => go(up(look, at, task, scrolled()))}
        onBack={() => go(back(look, at))}
        onLeave={close}
      />
    ),
  };
};

const optionId = (listId: string, chosen: string | null): string => `${listId}-${chosen ?? "add"}`;

type ListProps = {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly id: string;
  readonly box: RefObject<HTMLInputElement | null>;
  readonly look: Look;
  readonly at: LookingAround;
  readonly query: string;
  readonly fills: DayToFill;
  readonly onPick: (task: Task) => void;
  readonly onAdd: () => void;
  readonly onOpenOrClose: (id: string) => void;
  readonly onUp: (id: string) => void;
  readonly onBack: () => void;
  readonly onLeave: () => void;
};

const faint = (text: ReactNode) => <span className="found-task-how">{text}</span>;

/** The list itself, over the page, under the box or over it. */
const FoundTasks = (props: ListProps) => {
  const { ref: list, id, box, look, at, query } = props;
  const rows = rowsIn(look, at);
  const level = at._tag === "Levels" ? at.before.length : 0;
  const isAsFound = level === 0 && rows.every(({ depth, isOpen }) => depth === 0 && !isOpen);
  const chosenId = optionId(id, at.chosen);
  const side = useRef<Side>(undefined);
  useLayoutEffect(() => {
    list.current?.showPopover();
  }, [list]);
  const lastQuery = useRef(query);
  useLayoutEffect(() => {
    if (query === lastQuery.current) return;
    lastQuery.current = query;
    // Typed on, what is found is there at once.
    if (list.current !== null) settleFoundTasks(list.current);
  });
  // Each time: as many are listed as match. It stays on its side while more is looked at: it would jump over the box.
  useLayoutEffect(() => {
    const place = () => {
      const row = box.current?.closest(".task-add-row");
      if (list.current === null || row == null) return;
      const { left: x, top, bottom, width } = row.getBoundingClientRect();
      list.current.style.inlineSize = `${width}px`;
      // While it is measured it is as high as it can be, which scrolls it back.
      const scroller = list.current.querySelector(SCROLLER);
      const scrollTop = scroller?.scrollTop ?? 0;
      side.current = placeBeside(
        list.current,
        { x, top, bottom },
        isAsFound ? undefined : side.current,
      );
      if (scroller !== null) scroller.scrollTop = scrollTop;
    };
    place();
    return onPlaceChange(list.current, place);
  });
  const seen = useRef<{ readonly at: LookingAround; readonly query: string }>(undefined);
  useLayoutEffect(() => {
    // Only when it is another one, or another list: someone may have scrolled it since.
    if (seen.current?.at === at && seen.current.query === query) return;
    seen.current = { at, query };
    document.getElementById(chosenId)?.closest(".found-task")?.scrollIntoView({ block: "nearest" });
  });
  // A finger on what takes no focus leaves it, and the keyboard, where they are.
  const leave = useEffectEvent(props.onLeave);
  useEffect(() => {
    const onPointerUp = ({ target }: PointerEvent) => {
      if (!(target instanceof Node)) return;
      const inside = [list.current, box.current?.closest(".task-add-row")];
      if (!inside.some((element) => element?.contains(target))) leave();
    };
    document.addEventListener("pointerup", onPointerUp, { capture: true });
    return () => document.removeEventListener("pointerup", onPointerUp, { capture: true });
  }, [list, box]);
  return (
    <div
      ref={list}
      // Not `auto`: that is closed by a press in the box.
      popover="manual"
      className="found-tasks"
      // The box keeps the focus, and the keyboard of a phone stays.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div key={level} className="found-tasks-page">
        {at._tag === "Levels" && at.of !== null && (
          <BackTo title={titleOf(look, at.before.at(-1)?.of)} onBack={props.onBack} />
        )}
        <ul
          id={id}
          role="listbox"
          aria-label={t(foundTasksMessages.label)}
          // Else one that scrolls is a stop for Tab.
          tabIndex={-1}
        >
          {showsAdding(at) && (
            <li
              role="none"
              className="found-task found-task-add"
              data-chosen={at.chosen === null}
              data-moves="add"
              onClick={props.onAdd}
            >
              <span className="found-task-fold">
                <PlusIcon />
              </span>
              <span
                id={optionId(id, null)}
                role="option"
                className="found-task-title"
                aria-selected={at.chosen === null}
              >
                {rich(foundTasksMessages.add, {
                  title: query.trim(),
                  how: faint,
                })}
              </span>
            </li>
          )}
          {rows.map((row) => (
            <FoundTask key={row.task.id} {...props} row={row} />
          ))}
        </ul>
        {at._tag === "Unfolded" && (
          <Hints
            row={rows.find(({ task }) => task.id === at.chosen)}
            look={look}
            fills={props.fills}
            isAsFound={isAsFound}
          />
        )}
      </div>
      {/* What goes is seen to go in here (found-tasks-motion.ts). */}
      <div className="found-tasks-leaving" aria-hidden="true" />
    </div>
  );
};

/** What the task with this ID is called; undefined for none. */
const titleOf = ({ all }: Look, id: string | null | undefined): string | undefined => {
  const task = typeof id === "string" ? all.get(id) : undefined;
  return task && taskName(task);
};

/** ‹ and what was seen before, which it goes back to: the task `title`, or what was found. */
const BackTo = (props: { readonly title: string | undefined; readonly onBack: () => void }) => {
  const { title } = props;
  return (
    <div className="found-tasks-back">
      <button
        type="button"
        tabIndex={-1}
        aria-label={
          title === undefined
            ? t(foundTasksMessages.backToResults)
            : t(foundTasksMessages.backTo, { title })
        }
        onClick={props.onBack}
      >
        <BackIcon />
        <span>{title ?? t(foundTasksMessages.results)}</span>
      </button>
    </div>
  );
};

const indented = (depth: number): CSSProperties & { readonly "--depth": number } => ({
  "--depth": depth,
});

/** A task found, or one under it or over it: a press puts it on the day, but on the buttons beside its name. */
const FoundTask = (props: ListProps & { readonly row: LookedAt }) => {
  const { id, look, at, row } = props;
  const { task, depth, below, isOpen, goesIn } = row;
  const { today } = props.fills;
  const inPlace = at._tag === "Unfolded";
  const { name, matches, above, aboveMatches } = look.all.shown(task, props.query);
  const day = look.all.isListed(task)
    ? t(foundTasksMessages.listed)
    : task.day === null
      ? t(foundTasksMessages.undated)
      : dayLabel(task.day, today, "open");
  const isOverdue = !look.all.isListed(task) && task.day !== null && task.day < today;
  const isChosen = task.id === at.chosen;
  const facts = [
    name,
    day,
    ...(above === "" ? [] : [t(foundTasksMessages.under, { path: above })]),
    ...(goesIn
      ? [
          t(
            !inPlace
              ? foundTasksMessages.below
              : isOpen
                ? foundTasksMessages.showsBelow
                : foundTasksMessages.hasBelow,
            { count: below },
          ),
        ]
      : []),
  ];
  const over = look.all.above(task).at(-1);
  /** Of a button in the row: the press is its own. */
  const does = (act: (id: string) => void) => ({
    type: "button" as const,
    tabIndex: -1,
    onClick: (event: { stopPropagation: () => void }) => {
      event.stopPropagation();
      act(task.id);
    },
  });
  return (
    <li
      role="none"
      className="found-task"
      data-chosen={isChosen}
      data-moves={task.id}
      style={indented(depth)}
      onClick={() => props.onPick(task)}
    >
      {inPlace &&
        (goesIn ? (
          <button
            {...does(props.onOpenOrClose)}
            className="found-task-fold"
            data-open={isOpen}
            aria-label={t(isOpen ? foundTasksMessages.hideBelow : foundTasksMessages.seeBelow, {
              title: name,
            })}
          >
            <ChevronRightIcon />
          </button>
        ) : (
          <span className="found-task-fold" />
        ))}
      <div className="found-task-text">
        <div
          id={optionId(id, task.id)}
          role="option"
          className="found-task-title"
          aria-selected={isChosen}
          aria-label={facts.join(t(tasksMessages.separator))}
        >
          <Marked text={name} ranges={matches} />
        </div>
        {row.above !== "" &&
          (row.canGoUp && over !== undefined ? (
            <button
              {...does(props.onUp)}
              className="found-task-above"
              aria-label={t(foundTasksMessages.seeAbove, { title: taskName(over) })}
            >
              {"↑ "}
              <Marked text={above} ranges={aboveMatches} />
            </button>
          ) : (
            <div className="found-task-above">
              <Marked text={above} ranges={aboveMatches} />
            </div>
          ))}
      </div>
      <span className="found-task-day" data-overdue={isOverdue} aria-hidden="true">
        {day}
      </span>
      {!inPlace && goesIn && (
        <button
          {...does(props.onOpenOrClose)}
          className="found-task-below"
          aria-label={t(foundTasksMessages.seeBelow, { title: name })}
        >
          {t(foundTasksMessages.below, { count: below })}
          <ChevronRightIcon />
        </button>
      )}
    </li>
  );
};

/** What the keys do now, at the foot of the list; for someone with a keyboard to look at. */
const Hints = (props: {
  readonly row: LookedAt | undefined;
  readonly look: Look;
  readonly fills: DayToFill;
  readonly isAsFound: boolean;
}) => {
  const { row, look, fills } = props;
  const messages = foundTasksMessages;
  const hints =
    row === undefined
      ? [["↓", messages.hintChoose] as const]
      : [
          [
            "Enter",
            look.all.isListed(row.task)
              ? messages.hintGoTo
              : fills.day === fills.today
                ? messages.hintToday
                : messages.hintThisDay,
          ] as const,
          ...(row.goesIn && !row.isOpen ? [["→", messages.hintSeeBelow] as const] : []),
          ...(row.isOpen
            ? [["←", messages.hintHideBelow] as const]
            : row.depth > 0
              ? [["←", messages.hintToParent] as const]
              : row.canGoUp
                ? [["←", messages.hintSeeAbove] as const]
                : []),
          ...(props.isAsFound ? [] : [["Esc", messages.hintBack] as const]),
        ];
  return (
    <p className="found-tasks-hints" data-moves="hints" aria-hidden="true">
      {hints.map(([key, message]) => (
        <span key={key}>
          <kbd>{key}</kbd> {t(message)}
        </span>
      ))}
    </p>
  );
};
