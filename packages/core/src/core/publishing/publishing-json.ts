import { isRecord } from "../../lib/record/index.ts";
import { err, fail, gen, ok, type Result } from "../../lib/result/index.ts";
import type { ArticleProperty, PublishingSettings } from "./publishing.ts";

/** Which field is not what it should be: `path`, `properties`. */
type Malformed = { readonly where: string };

const parseText = (value: unknown, where: string): Result<string, Malformed> =>
  value === undefined ? ok("") : typeof value === "string" ? ok(value) : err({ where });

const parseProperty = (raw: unknown): ArticleProperty | undefined => {
  if (!isRecord(raw)) return undefined;
  const { name, from, value = "", optional = false, options = [], list = false, ...unknown } = raw;
  if (typeof name !== "string" || typeof value !== "string") return undefined;
  if (typeof list !== "boolean" || typeof optional !== "boolean" || !Array.isArray(options)) {
    return undefined;
  }
  const all = { name, list, unknown };
  if (from === "auto") return { ...all, from, value };
  if (from === "typed") return { ...all, from, value, optional };
  const texts = options.filter((option) => typeof option === "string");
  return from === "choice" && texts.length === options.length
    ? { ...all, from, options: texts }
    : undefined;
};

/** What `raw`, the part of the settings file about publishing, says. */
export const parsePublishing = (raw: unknown): Result<PublishingSettings, Malformed> =>
  gen(function* () {
    if (!isRecord(raw)) return yield* fail({ where: "" });
    const { repo, branch, path, url, properties = [], ...unknown } = raw;
    if (!Array.isArray(properties)) return yield* fail({ where: "properties" });
    const parsed = properties.map(parseProperty);
    const known = parsed.filter((property) => property !== undefined);
    if (known.length < parsed.length) return yield* fail({ where: "properties" });
    return {
      repo: yield* parseText(repo, "repo"),
      branch: yield* parseText(branch, "branch"),
      path: yield* parseText(path, "path"),
      url: yield* parseText(url, "url"),
      properties: known,
      unknown,
    };
  });

const propertyJson = (property: ArticleProperty) => ({
  name: property.name,
  from: property.from,
  ...(property.from === "choice"
    ? { options: property.options }
    : property.value === ""
      ? {}
      : { value: property.value }),
  ...(property.from === "typed" && property.optional ? { optional: true } : {}),
  ...(property.list ? { list: true } : {}),
  ...property.unknown,
});

/** `settings` as the settings file has them; undefined when there is nothing to say. */
export const publishingJson = ({
  properties,
  unknown,
  ...texts
}: PublishingSettings): Record<string, unknown> | undefined => {
  const json = {
    ...Object.fromEntries(Object.entries(texts).filter(([, text]) => text !== "")),
    ...(properties.length === 0 ? {} : { properties: properties.map(propertyJson) }),
    ...unknown,
  };
  return Object.keys(json).length === 0 ? undefined : json;
};
