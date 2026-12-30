import { type Day, isDay } from "../tasks/index.ts";
import { fixedValue, textValue, type YamlValue } from "./yaml.ts";

/** Fields of the settings file this version does not know: kept as they are, and written back. */
type UnknownFields = Readonly<Record<string, unknown>>;

/**
 * Where a property's value comes from: `auto`, by a rule or fixed, without
 * asking (自動帶入); `typed` as the note is published, `value` there to start
 * with (發布時填); or a `choice` of `options`, the first chosen to start with
 * (發布時選).
 */
export type PropertySource =
  | { readonly from: "auto"; readonly value: string }
  | { readonly from: "typed"; readonly value: string; readonly optional: boolean }
  | { readonly from: "choice"; readonly options: readonly string[] };

/** A property (屬性) every article gets. */
export type ArticleProperty = PropertySource & {
  readonly name: string;
  /** Whether it is written as a list, with the one value in it (寫成清單). */
  readonly list: boolean;
  readonly unknown: UnknownFields;
};

/** Where and how the notes of the vault are published (發布): part of the vault's settings. */
export type PublishingSettings = {
  /** `owner/name` on GitHub; "" while there is none, as with the others. */
  readonly repo: string;
  readonly branch: string;
  /** The rule for where an article's file goes in the repo (文章的位置). */
  readonly path: string;
  /** The rule for its address on the site (網址). */
  readonly url: string;
  readonly properties: readonly ArticleProperty[];
  readonly unknown: UnknownFields;
};

export const noPublishing: PublishingSettings = {
  repo: "",
  branch: "",
  path: "",
  url: "",
  properties: [],
  unknown: {},
};

// Variables ----------------------------------------------------------------

/** What `{title}`, `{date}`, `{year}` and `{name}` of a rule stand for. */
export type Variables = { readonly date: Day; readonly name: string; readonly title: string };

const VARIABLE = /\{(title|date|year|name)\}/g;

export const hasVariables = (rule: string): boolean => rule.search(VARIABLE) !== -1;

/** `rule` with its variables filled in, once: what one of them says is not looked at again. */
export const fillIn = (rule: string, { date, name, title }: Variables): string =>
  rule.replace(VARIABLE, (_, variable: string) =>
    variable === "date"
      ? date
      : variable === "year"
        ? date.slice(0, 4)
        : variable === "name"
          ? name
          : title,
  );

/** The first day written in `made`, which a rule made. */
export const dayIn = (made: string): Day | undefined =>
  /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g.exec(made)?.find(isDay);

const NAME = String.raw`[a-z\d]+(?:-[a-z\d]+)*`;

/** The English name in `made`, if it is `rule` that made it. */
export const nameIn = (rule: string, made: string): string | undefined => {
  let isFirst = true;
  const pattern = rule
    .split(/(\{(?:date|year|name)\})/)
    .map((part) => {
      if (part === "{date}") return String.raw`\d{4}-\d{2}-\d{2}`;
      if (part === "{year}") return String.raw`\d{4}`;
      if (part !== "{name}") return part.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`);
      const group = isFirst ? `(${NAME})` : String.raw`\1`;
      isFirst = false;
      return group;
    })
    .join("");
  return new RegExp(`^${pattern}$`).exec(made)?.[1];
};

/** What `rule` fills in without asking. A day and a year alone are no text to a site: it sorts by them. */
export const autoValue = (rule: string, variables: Variables): YamlValue => {
  const text = fillIn(rule, variables);
  return !hasVariables(rule) || rule === "{date}" || rule === "{year}"
    ? fixedValue(text)
    : textValue(text);
};

// What is right --------------------------------------------------------------

/** Whether `name` can be the English name (英文名稱) of an article: `naruhodo-2`. */
export const isArticleName = (name: string): boolean => /^[a-z\d]+(?:-[a-z\d]+)*$/.test(name);

/** Whether `repo` names a repo of GitHub: `owner/name`. */
export const isRepo = (repo: string): boolean =>
  /^[a-z\d](?:[a-z\d-]*[a-z\d])?\/(?!\.{1,2}$)[\w.-]{1,100}$/i.test(repo);

/** GitHub takes a repo's name in any case for the same one. */
export const isSameRepo = (one: string, other: string): boolean =>
  one.toLowerCase() === other.toLowerCase();

/** Whether git takes `branch` for a branch's name. */
export const isBranch = (branch: string): boolean =>
  branch.length <= 200 &&
  !/[\s\p{Cc}~^:?*[\\]|\.\.|@\{|\/\/|^[/-]|[/.]$|^@$/u.test(branch) &&
  branch
    .split("/")
    .every((part) => part !== "" && !part.startsWith(".") && !part.endsWith(".lock"));

/** Whether `path` can name an article's file in a repo: below a folder at least, and nowhere outside the repo or in git's own. */
export const isArticlePath = (path: string): boolean => {
  const parts = path.split("/");
  return (
    parts.length > 1 &&
    path.length <= 1000 &&
    !/[\\\p{Cc}\p{Cs}]/u.test(path) &&
    parts.every((part) => !["", ".", ".."].includes(part) && part.toLowerCase() !== ".git")
  );
};

/**
 * Whether the file at `path` may be updated (更新), or taken down (取消發布), from a note that says it
 * was published there, as anyone who writes in the vault can: nothing GitHub runs. Where
 * Kushi did not put it there, the person is asked first (`repoChanges`, `removalOf`).
 */
export const isUpdatedAt = (path: string): boolean =>
  isArticlePath(path) && !path.split("/").some((part) => part.toLowerCase() === ".github");

/** Every browser, Node and Worker has it; `core` has no types for what is not of the language. */
declare const URL: { readonly canParse: (url: string) => boolean };

/** Whether `url` may be opened as an article's. */
export const isWebAddress = (url: string): boolean =>
  URL.canParse(url) && /^https?:\/\/[^\s\p{Cc}/?#"<>\\]+(?:[/?#][^\s\p{Cc}"<>\\]*)?$/iu.test(url);

/** Any article, to see what a rule makes. */
const EXAMPLE: Variables = { date: "2026-12-30", name: "my-article", title: "" };

/** Why a rule cannot be used. */
export type RuleProblem =
  | "empty"
  | "nameNotInFolder"
  | "unknownVariable"
  | "notAPath"
  | "notAnAddress";

/** Whether `rule` has a variable there is none of here: `{title}`, which a path cannot hold, or `{slug}`. */
const hasOtherVariables = (rule: string): boolean =>
  /[{}]/.test(rule.replace(/\{(?:date|year|name)\}/g, ""));

/** What is wrong with the rule for an article's place; undefined when nothing is. */
export const pathRuleProblem = (rule: string): RuleProblem | undefined => {
  if (rule === "") return "empty";
  if (hasOtherVariables(rule)) return "unknownVariable";
  if (!isArticlePath(fillIn(rule, EXAMPLE))) return "notAPath";
  return rule.slice(0, rule.lastIndexOf("/")).includes("{name}") ? undefined : "nameNotInFolder";
};

/** What is wrong with the rule for an article's address; undefined when nothing is. */
export const urlRuleProblem = (rule: string): RuleProblem | undefined => {
  if (rule === "") return "empty";
  if (hasOtherVariables(rule)) return "unknownVariable";
  return isWebAddress(fillIn(rule, EXAMPLE)) ? undefined : "notAnAddress";
};

/** Whether the settings say all there is to say to publish a note. */
export const isSetUp = ({ repo, branch, path, url }: PublishingSettings): boolean =>
  isRepo(repo) &&
  isBranch(branch) &&
  pathRuleProblem(path) === undefined &&
  urlRuleProblem(url) === undefined;

/** The properties Kushi gives a published note, which are never sent: its address, and its file in the repo. */
export const PUBLISHED = "published";
export const PUBLISHED_TO = "published_to";

const isKushis = (name: string): boolean => name === PUBLISHED || name === PUBLISHED_TO;

export type PropertyProblem = "noName" | "kushis" | "nameTaken" | "noValue" | "noOptions";

/** What is wrong with `property` beside `others`; undefined when nothing is. */
export const propertyProblem = (
  property: ArticleProperty,
  others: readonly ArticleProperty[],
): PropertyProblem | undefined => {
  if (property.name.trim() === "") return "noName";
  if (isKushis(property.name)) return "kushis";
  if (others.some(({ name }) => name === property.name)) return "nameTaken";
  if (property.from === "auto" && property.value === "") return "noValue";
  return property.from === "choice" && property.options.length === 0 ? "noOptions" : undefined;
};

/** The properties of `settings` there is nothing wrong with, which are those that count. */
export const usableProperties = ({ properties }: PublishingSettings): readonly ArticleProperty[] =>
  properties.filter(
    (property, index) => propertyProblem(property, properties.slice(0, index)) === undefined,
  );
