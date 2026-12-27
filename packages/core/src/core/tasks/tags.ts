import { type MatchRange } from "../links/index.ts";
import { matchKey } from "../vault/match-key.ts";
import type { Task, TasksFile } from "./task.ts";

/**
 * A tag (標籤) of a task: what follows a `#` in its title, without the `#`.
 * The title is what is kept, as it was typed; the tags are only read from it (ADR 0020).
 */
export type Tag = string;

/** What a tag is made of: letters with their marks, digits, emoji, `-`, `_` and `/`. Anything else ends it. */
const PART = String.raw`[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{200D}\u{E0020}-\u{E007F}\-_/]`;

/** What joins or marks the character before it, and so begins no tag: the `#` of the emoji `#️⃣` has them. */
const JOINS = String.raw`[\p{M}\u{200D}]`;

/** A `#` at the start or after a space, and what follows it; `#593`, all digits, is the number of something. */
const TAGS = new RegExp(String.raw`(?<=^|\s)#(?!${JOINS})(?!\p{N}+(?!${PART}))${PART}+`, "gu");

/** What `tag` is told from others by: its case does not matter. */
export const tagKey = (tag: Tag): string => matchKey(tag);

/** `tag` as it is written in a title. */
export const writtenTag = (tag: Tag): string => `#${tag}`;

/** The tag `text` is, written with its `#` or without; undefined when it is none. */
export const tagOf = (text: string): Tag | undefined => {
  const written = writtenTag(text.trim().replace(/^#/u, ""));
  const [tag] = tagsIn(written);
  return tag !== undefined && writtenTag(tag) === written ? tag : undefined;
};

/** The tags in `title`, in the order they were typed, each once, as it was typed first. */
export const tagsIn = (title: string): readonly Tag[] => {
  const tags = new Map<string, Tag>();
  for (const [written] of title.matchAll(TAGS)) {
    const tag = written.slice(1);
    if (!tags.has(tagKey(tag))) tags.set(tagKey(tag), tag);
  }
  return [...tags.values()];
};

export const hasTag = ({ tags }: Pick<Task, "tags">, tag: Tag): boolean =>
  tags.some((one) => tagKey(one) === tagKey(tag));

/** `title` with `tag` at its end, unless it has it already; a blank one stays blank. */
export const withTag = (title: string, tag: Tag): string =>
  title.trim() === "" || hasTag({ tags: tagsIn(title) }, tag)
    ? title
    : `${title.trimEnd()} ${writtenTag(tag)}`;

/** Whether something is said in `text`: more than punctuation. */
const saysSomething = (text: string): boolean => /[^\p{P}\s]/u.test(text);

const textIn = (title: string, parts: readonly MatchRange[]): string =>
  parts.map(({ from, to }) => title.slice(from, to)).join("");

/** The parts of `title` that are not its tags, or only not those `isLeftOut`, nor the spaces they leave behind. */
const partsWithoutTags = (
  title: string,
  isLeftOut: (tag: Tag) => boolean = () => true,
): readonly MatchRange[] => {
  const parts: MatchRange[] = [];
  let from = 0;
  for (const { 0: written, index } of title.matchAll(TAGS)) {
    if (!isLeftOut(written.slice(1))) continue;
    const before = title.slice(from, index);
    // One of the spaces around it stays: the one after it.
    parts.push({ from, to: from + before.trimEnd().length });
    from = index + written.length;
  }
  if (from === 0) return [{ from: 0, to: title.length }];
  parts.push({ from, to: title.length });
  // None at the ends.
  const said = parts.filter((part) => title.slice(part.from, part.to).trim() !== "");
  const [first, last] = [said[0], said.at(-1)];
  if (first === undefined || last === undefined) return [];
  const start = first.from + title.slice(first.from, first.to).search(/\S/u);
  const end = last.from + title.slice(last.from, last.to).trimEnd().length;
  return said.map((part) => ({
    from: part === first ? start : part.from,
    to: part === last ? end : part.to,
  }));
};

/** The parts of `title` that are its name (`taskName`): all of it when nothing but its tags is said in it. */
const partsOfName = (title: string): readonly MatchRange[] => {
  const parts = partsWithoutTags(title);
  return saysSomething(textIn(title, parts)) ? parts : [{ from: 0, to: title.length }];
};

/**
 * What a task is called wherever only its name is said, and in its row: its
 * title without its tags. One that is nothing but tags is called by them.
 */
export const taskName = ({ title }: Pick<Task, "title">): string =>
  textIn(title, partsOfName(title));

/** The tags shown after the name of `task` (`taskName`): none when they are the name. */
export const tagsBeside = (
  { title, tags }: Pick<Task, "title" | "tags">,
  /** The one that all of the list have, which is not said of each. */
  known?: Tag,
): readonly Tag[] =>
  tags.length > 0 && taskName({ title }) === title
    ? []
    : tags.filter((tag) => known === undefined || tagKey(tag) !== tagKey(known));

/** Whether `title` is nothing but tags, which are its name then. */
const isOnlyTags = (title: string): boolean =>
  tagsIn(title).length > 0 && taskName({ title }) === title;

/** The title of a task called `name` with `tags` after it, each once. */
const titleOf = (name: string, tags: readonly Tag[]): string =>
  [...(name === "" ? [] : [name]), ...tagsIn(tags.map(writtenTag).join(" ")).map(writtenTag)].join(
    " ",
  );

/**
 * `title` with `tag` or, not `on`, without it: its name, and after it all its
 * tags. Unchanged when it is so already, or when nothing would be left.
 */
export const setTag = (title: string, tag: Tag, on: boolean): string => {
  const tags = tagsIn(title);
  if (hasTag({ tags }, tag) === on) return title;
  const name = isOnlyTags(title) ? "" : taskName({ title });
  const after = on ? [...tags, tag] : tags.filter((one) => tagKey(one) !== tagKey(tag));
  return titleOf(name, after) || title;
};

/** A title edited by its name alone: what is typed as the name, and the tags kept beside it. */
export type NameTyped = { readonly text: string; readonly tags: readonly Tag[] };

/**
 * `title`, half typed as a whole, it may be, as it is edited by its name
 * alone. Of its tags those that the title it `was` had are beside it: one
 * typed since may not be whole yet.
 */
export const nameTypedIn = (title: string, was: string): NameTyped => {
  const kept = tagsIn(title);
  const tags = tagsBeside({ title: was, tags: tagsIn(was) }).filter((tag) =>
    hasTag({ tags: kept }, tag),
  );
  if (tags.length === 0) return { text: title, tags };
  const text = textIn(
    title,
    partsWithoutTags(title, (tag) => hasTag({ tags }, tag)),
  );
  // What is typed next is a word of its own.
  return { text: text === "" ? text : text + title.slice(title.trimEnd().length), tags };
};

/**
 * The title of a task that `was` called otherwise and is now as `name` has
 * it: the tags typed in the name go after those beside it. A name not changed
 * leaves the title as it was, and one cleared leaves it the name it had.
 */
export const titleNamed = ({ text, tags }: NameTyped, was: string): string => {
  const before = nameTypedIn(was, was);
  if (text.trim() === before.text.trim() && tags.length === before.tags.length) return was;
  const typed = tagsIn(text);
  const name = textIn(text, partsWithoutTags(text)).trim();
  if (typed.length === 0) return name === "" ? was : titleOf(name, tags);
  if (saysSomething(name)) return titleOf(name, [...tags, ...typed]);
  return isOnlyTags(was) ? text : titleOf(taskName({ title: was }), [...tags, ...typed]);
};

/**
 * What a box of the whole title goes on with from `name`, half typed, and
 * where its caret is: after the name, or at the end after a tag being typed.
 */
export const wholeTitle = ({
  text,
  tags,
}: NameTyped): { readonly title: string; readonly caret: number } => {
  const typed = tagsIn(text);
  const beside = tags.filter((tag) => !hasTag({ tags: typed }, tag)).map(writtenTag);
  const tag = typedTagAt(text, text.length);
  if (tag === undefined) return { title: [text, ...beside].join(" "), caret: text.length };
  const name = text.slice(0, tag.from).trimEnd();
  const title = [...(name === "" ? [] : [name]), ...beside, text.slice(tag.from)].join(" ");
  return { title, caret: title.length };
};

/** Where in the name of a task (`taskName`) what is at `ranges` of its `title` is; what is in its tags is nowhere. */
export const rangesInName = (
  title: string,
  ranges: readonly MatchRange[],
): readonly MatchRange[] => {
  let before = 0;
  return partsOfName(title).flatMap((part) => {
    const shift = before - part.from;
    before += part.to - part.from;
    return ranges
      .map(({ from, to }) => ({ from: Math.max(from, part.from), to: Math.min(to, part.to) }))
      .filter(({ from, to }) => from < to)
      .map(({ from, to }) => ({ from: from + shift, to: to + shift }));
  });
};

/** A tag the tasks have, and how many of those that have it are still to do. */
export type UsedTag = { readonly tag: Tag; readonly open: number };

const names = new Intl.Collator("en", { numeric: true });

/**
 * The tags of the tasks of `file`, no deleted one's: those most tasks still
 * to do have first, and of as many the last by name, so a later month is
 * before an earlier. Written in more than one way, it is as the task made last has it.
 */
export const usedTags = (file: TasksFile): readonly UsedTag[] => {
  const used = new Map<string, UsedTag>();
  for (const { tags, status, deleted } of file.tasks) {
    if (deleted) continue;
    for (const tag of tags) {
      const open = used.get(tagKey(tag))?.open ?? 0;
      used.set(tagKey(tag), { tag, open: open + (status === "open" ? 1 : 0) });
    }
  }
  return [...used.values()].toSorted((a, b) => b.open - a.open || names.compare(b.tag, a.tag));
};

/** Those of `tags` that have what is typed, with a `#` before it or not. */
export const findTags = (tags: readonly UsedTag[], typed: string): readonly UsedTag[] => {
  const key = tagKey(typed.trim().replace(/^[#＃]/u, ""));
  return tags.filter(({ tag }) => tagKey(tag).includes(key));
};

/** A tag being typed: where its `#` is, what follows that up to the caret, and what of a tag goes on after it. */
export type TypedTag = { readonly from: number; readonly typed: string; readonly rest: string };

const TYPED = new RegExp(String.raw`(?<=^|\s)#(?!${JOINS})(${PART}*)$`, "u");
const REST = new RegExp(`^${PART}*`, "u");

/** The tag that ends at `caret` of `title`, one of nothing but its `#` too; undefined when none does. */
export const typedTagAt = (title: string, caret: number): TypedTag | undefined => {
  const typed = TYPED.exec(title.slice(0, caret))?.[1];
  return typed === undefined
    ? undefined
    : {
        from: caret - typed.length - 1,
        typed,
        rest: REST.exec(title.slice(caret))?.[0] ?? "",
      };
};

/**
 * What there is to complete `typed` with, of `tags` (`usedTags`): nothing
 * once it is one of them. Only digits may be the number of something
 * (`#12`): they are completed to a tag that begins with them, no other.
 */
export const completionsOf = (tags: readonly UsedTag[], typed: string): readonly UsedTag[] => {
  if (tags.some(({ tag }) => tagKey(tag) === tagKey(typed))) return [];
  const found = findTags(tags, typed);
  return /^\p{N}+$/u.test(typed)
    ? found.filter(({ tag }) => tagKey(tag).startsWith(tagKey(typed)))
    : found;
};
