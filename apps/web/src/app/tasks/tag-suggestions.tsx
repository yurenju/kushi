import {
  type AriaAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  completionsOf,
  type Tag,
  type TypedTag,
  typedTagAt,
  usedTags,
  writtenTag,
} from "@kushi/core/core/tasks/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { MOST_TAGS, TagList, tagOptionId } from "./tag-list.tsx";
import { useTasks } from "./task-store.ts";
import "../styles/task-tags.css";

type TitleBoxElement = HTMLInputElement | HTMLTextAreaElement;

/** The tag being typed in the box; `closed` once Esc closed its list, until the caret leaves it; `composing` while an input method is. */
type Typed = TypedTag & { readonly closed: boolean; readonly composing: boolean };

/** The tag that ends at the caret of `box`. */
const typedIn = (box: TitleBoxElement): TypedTag | undefined => {
  const { selectionStart, selectionEnd, value } = box;
  return selectionStart === null || selectionStart !== selectionEnd
    ? undefined
    : typedTagAt(value, selectionStart);
};

/**
 * The tag being typed in the box, after `before`. Only typing (`mayOpen`)
 * begins one: a caret that passes through a tag does not, nor a change in
 * the middle of one, what is after it being its own. A `#` typed before
 * other text does, and that text stays as it is.
 */
const following = (
  before: Typed | undefined,
  now: TypedTag | undefined,
  mayOpen: boolean,
): Typed | undefined => {
  if (now === undefined) return undefined;
  if (before?.from === now.from && (before.closed || before.rest === now.rest)) {
    return before.typed === now.typed && before.rest === now.rest && !before.composing
      ? before
      : { ...now, closed: before.closed, composing: false };
  }
  return mayOpen && (now.typed === "" || now.rest === "")
    ? { ...now, closed: false, composing: false }
    : undefined;
};

/** That tag, as the box is typed in and its caret moves. */
const useTypedTag = (box: RefObject<TitleBoxElement | null>) => {
  const [typed, setTyped] = useState<Typed>();
  useEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    let composing = false;
    const follow = (mayOpen: boolean) => {
      if (composing) return;
      const now = typedIn(element);
      setTyped((before) => following(before, now, mayOpen));
    };
    const listeners: Readonly<Record<string, () => void>> = {
      input: () => follow(true),
      compositionstart: () => {
        composing = true;
        // The input method has a list of its own then.
        setTyped((before) => before && { ...before, composing: true });
      },
      compositionend: () => {
        composing = false;
        follow(true);
      },
      focusout: () => setTyped(undefined),
    };
    // On the document, after React has told the box's owner of what was typed: drawn
    // before that, a box whose value the owner keeps would get the old one back.
    const onEvent = (event: Event) => {
      if (event.target === element) listeners[event.type]?.();
    };
    const onSelectionChange = () => {
      if (document.activeElement === element) follow(false);
    };
    for (const type of Object.keys(listeners)) document.addEventListener(type, onEvent);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      for (const type of Object.keys(listeners)) document.removeEventListener(type, onEvent);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [box]);
  const close = () => setTyped((before) => before && { ...before, closed: true });
  return { typed, close } as const;
};

/** Where the character at `index` of `box` is in the window: a box does not tell, so its text is laid out over it. */
const characterIn = (
  box: TitleBoxElement,
  index: number,
): { x: number; top: number; bottom: number } => {
  const style = getComputedStyle(box);
  const mirror = document.createElement("div");
  for (const name of [
    "font",
    "letter-spacing",
    "padding",
    "border-width",
    "border-style",
    "box-sizing",
    "text-indent",
  ]) {
    mirror.style.setProperty(name, style.getPropertyValue(name));
  }
  const { left, top, bottom, width } = box.getBoundingClientRect();
  const isOneLine = box instanceof HTMLInputElement;
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.insetInlineStart = `${left}px`;
  mirror.style.insetBlockStart = `${top}px`;
  mirror.style.inlineSize = `${width}px`;
  mirror.style.whiteSpace = isOneLine ? "pre" : "pre-wrap";
  mirror.style.overflowWrap = isOneLine ? "normal" : "anywhere";
  const text = document.createTextNode(box.value);
  mirror.append(text);
  // Beside the box, and so in the same dialog, which may be in a place of its own.
  box.after(mirror);
  const range = document.createRange();
  range.setStart(text, Math.min(index, text.length));
  range.setEnd(text, Math.min(index + 1, text.length));
  const character = range.getBoundingClientRect();
  // From where it was put, which is not over the box in a pane that places what is fixed in it.
  const put = mirror.getBoundingClientRect();
  mirror.remove();
  const x = left + character.left - put.left - box.scrollLeft;
  const down = top - put.top - box.scrollTop;
  return isOneLine
    ? { x, top, bottom }
    : { x, top: character.top + down, bottom: character.bottom + down };
};

/** Puts `list` under the character at `index` of `box`, or over it where there is more room, within what the keyboard leaves. */
const placeAt = (list: HTMLElement, box: TitleBoxElement, index: number) => {
  const { x, top, bottom } = characterIn(box, index);
  const viewport = window.visualViewport;
  const start = viewport?.offsetTop ?? 0;
  const end = start + (viewport?.height ?? document.documentElement.clientHeight);
  const gap = Number.parseFloat(getComputedStyle(list).getPropertyValue("--gap")) || 0;
  const [over, under] = [top - start - 2 * gap, end - bottom - 2 * gap];
  list.style.maxBlockSize = "";
  const height = list.offsetHeight;
  const isUnder = height <= under || under >= over;
  const most = Math.max(0, isUnder ? under : over);
  list.style.maxBlockSize = `${most}px`;
  const room = document.documentElement.clientWidth - list.offsetWidth - gap;
  list.style.insetInlineStart = `${Math.max(gap, Math.min(x, room))}px`;
  list.style.insetBlockStart = `${isUnder ? bottom + gap : top - gap - Math.min(height, most)}px`;
};

/** The list itself, over the page, where its tag is typed. */
const Suggestions = (props: {
  readonly box: RefObject<TitleBoxElement | null>;
  readonly at: number;
  readonly chosenId: string;
  readonly children: ReactNode;
}) => {
  const { box, at } = props;
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.showPopover();
  }, []);
  // Each time: as many are listed as match, and what is typed may be on another line.
  useLayoutEffect(() => {
    const place = () => {
      if (list.current !== null && box.current !== null) placeAt(list.current, box.current, at);
    };
    place();
    const viewport = window.visualViewport;
    const onScroll = ({ target }: Event) => {
      if (target !== list.current) place();
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  });
  useLayoutEffect(() => {
    document.getElementById(props.chosenId)?.scrollIntoView({ block: "nearest" });
  }, [props.chosenId]);
  return (
    <div
      ref={list}
      // Not `auto`: that closes the menu or the date field another is in, and is closed by a press in the box.
      popover="manual"
      className="tag-suggestions"
      // Nor the space around them takes the focus.
      onMouseDown={(event) => event.preventDefault()}
    >
      {props.children}
    </div>
  );
};

/**
 * Completing the tags (標籤) typed in the title of a task in `box`: after a
 * `#`, those the tasks have are listed under it. ↑↓ go through them, Enter
 * or Tab puts the chosen one in with a space after it, as a click does, and
 * Esc closes the list until the caret leaves that tag. While it is open
 * those keys are its own: `onKey`, called before the box does anything with
 * a key, tells whether it took it. `boxProps` go on the box, `list` after it.
 */
export const useTagSuggestions = (
  box: RefObject<TitleBoxElement | null>,
): {
  readonly boxProps: AriaAttributes;
  readonly onKey: (event: KeyboardEvent) => boolean;
  readonly list: ReactNode;
} => {
  const { file } = useTasks();
  const { typed, close } = useTypedTag(box);
  const id = useId();
  const open = typed !== undefined && !typed.closed && !typed.composing;
  const used = useMemo(() => (open ? usedTags(file) : []), [open, file]);
  const tags = open ? completionsOf(used, typed.typed) : [];
  /** The one chosen of those listed for `of`: for anything else typed, the first. */
  const [choice, setChoice] = useState({ of: "", index: 0 });
  const of = open ? `${typed.from}#${typed.typed}` : "";
  const count = Math.min(tags.length, MOST_TAGS);
  const chosen = choice.of === of && choice.index < count ? choice.index : 0;

  if (!open || count === 0) {
    return { boxProps: { "aria-autocomplete": "list" }, onKey: () => false, list: null };
  }

  const put = (tag: Tag | undefined) => {
    const element = box.current;
    if (element === null || tag === undefined) return;
    element.focus();
    element.setSelectionRange(typed.from, typed.from + 1 + typed.typed.length);
    // As if typed: it can be undone, and the box is told.
    document.execCommand("insertText", false, `${writtenTag(tag)} `);
  };
  const step = (by: number) => setChoice({ of, index: (chosen + by + count) % count });
  const onKey = (event: KeyboardEvent): boolean => {
    if (isCompositionEvent(event.nativeEvent)) return false;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
    const keys: Record<string, (() => void) | undefined> = {
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      Enter: () => put(tags[chosen]?.tag),
      Tab: () => put(tags[chosen]?.tag),
      Escape: close,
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
      "aria-autocomplete": "list",
      "aria-controls": id,
      "aria-activedescendant": tagOptionId(id, chosen),
    },
    onKey,
    list: (
      <Suggestions box={box} at={typed.from} chosenId={tagOptionId(id, chosen)}>
        <TagList id={id} tags={tags} chosen={chosen} onChoose={({ tag }) => put(tag)} />
      </Suggestions>
    ),
  };
};
