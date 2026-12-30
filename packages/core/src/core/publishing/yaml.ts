// The little YAML that publishing (發布) and the properties (屬性) of notes
// need: one value on one line. Written by YAML 1.1's rules too, as many a site
// still reads its files by those: `yes` and `1:30` are no text there.

/** One value: its text, and as it stands in YAML. */
export type YamlValue = { readonly text: string; readonly yaml: string };

/** What a plain scalar cannot start with, or hold. */
const NOT_PLAIN =
  /^[\s\-?:,[\]{}#&*!|>'"%@`=~]|: |:$|\s#|\s$|[\p{Cc}\u2028\u2029\uFEFF\uFFFE\uFFFF]|\p{Cs}/u;

/** What a plain scalar is read as, when that is not text: null, a boolean, a number, a date or a time. */
const NOT_TEXT =
  /^(?:null|true|false|yes|no|on|off|y|n|<<|\.(?:inf|nan)|e\d+|[-+.\d][-+.:\dxob_a-ftz ]*)$/i;

/** Characters JSON leaves as they are and YAML does not take, or takes for a line's end. */
const UNPRINTABLE = /[\u007f-\u009f\u2028\u2029\uFEFF\uFFFE\uFFFF]/g;

/** `text` in YAML, read back as that text whatever it looks like: quoted only where it has to be. */
export const yamlOf = (text: string): string =>
  text === "" || NOT_PLAIN.test(text) || NOT_TEXT.test(text)
    ? JSON.stringify(text).replace(
        UNPRINTABLE,
        (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
      )
    : text;

export const textValue = (text: string): YamlValue => ({ text, yaml: yamlOf(text) });

/** What `"…"` says; undefined for an escape JSON does not have either. */
const doubleQuoted = (yaml: string): string | undefined => {
  if (!/^"(?:[^"\\]|\\(?:["\\/bfnrt]|u[\da-f]{4}))*"$/i.test(yaml)) return undefined;
  const parsed: unknown = JSON.parse(yaml.replaceAll("\t", "\\t"));
  return typeof parsed === "string" ? parsed : undefined;
};

/**
 * The value written as `yaml`: plain or in quotes, on one line, and what
 * comes after ` #` left out. Undefined for anything else: a list or mapping in
 * brackets, an anchor, a block of text.
 */
export const readYaml = (yaml: string): YamlValue | undefined => {
  const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*(?:\s#.*)?$/.exec(yaml.trim())?.[1];
  if (quoted !== undefined) {
    const text = quoted.startsWith('"')
      ? doubleQuoted(quoted)
      : quoted.slice(1, -1).replaceAll("''", "'");
    return text === undefined ? undefined : { text, yaml: quoted };
  }
  const plain = yaml.replace(/(?:^|\s)#.*$/, "").trim();
  if (/^(?:[-?:](?:\s|$)|[,[\]{}&*!|>'"%@`])|:\s|:$|\p{Cc}/u.test(plain)) return undefined;
  return { text: plain === "~" ? "" : plain, yaml: plain };
};

/** The value written for a fixed `text`: as YAML when it is some on its own (`false`, `"a"`, `2`), else as text. */
export const fixedValue = (text: string): YamlValue => {
  const read = text.trim() === text ? readYaml(text) : undefined;
  return read?.yaml === text && text !== "" ? read : textValue(text);
};

/** The lines of the property `name`: `name: value`, or each of `values` on a line of its own as a list. */
export const propertyLines = (
  name: string,
  values: readonly YamlValue[],
  isList: boolean,
): readonly string[] =>
  isList
    ? values.length === 0
      ? [`${yamlOf(name)}: []`]
      : [`${yamlOf(name)}:`, ...values.map(({ yaml }) => `  - ${yaml}`)]
    : [`${yamlOf(name)}: ${values[0]?.yaml ?? '""'}`];
