// What `pnpm security:check` makes of a setting: as expected, different, or
// not readable. What could not be read never counts as passed.

/** A setting as read, or why it could not be. */
export type Reading =
  | { readonly _tag: "Read"; readonly value: unknown }
  | { readonly _tag: "Unread"; readonly why: string };

export const read = (value: unknown): Reading => ({ _tag: "Read", value });
export const unread = (why: string): Reading => ({ _tag: "Unread", why });

/** One setting to check. `expected` is compared as JSON, lists in any order. */
export type Item = {
  readonly name: string;
  readonly expected: unknown;
  readonly actual: Reading;
};

export type Finding = {
  readonly name: string;
  readonly result: "match" | "differs" | "unread";
  /** What to print under it: expected and actual, or why it could not be read. */
  readonly detail: readonly string[];
};

/** JSON with keys, and the members of lists, in one order: neither has a meaning here. */
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).toSorted().join(", ")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, each]) => `${key}: ${canonical(each)}`);
    return `{ ${entries.join(", ")} }`;
  }
  return JSON.stringify(value) ?? "nothing";
};

export const judge = ({ name, expected, actual }: Item): Finding => {
  if (actual._tag === "Unread") return { name, result: "unread", detail: [actual.why] };
  const [wanted, found] = [canonical(expected), canonical(actual.value)];
  return wanted === found
    ? { name, result: "match", detail: [] }
    : { name, result: "differs", detail: [`expected: ${wanted}`, `actual:   ${found}`] };
};

const LABELS = { differs: "DIFFERENT", unread: "NOT READ", match: "ok" } as const;

/** The report: what needs a look, then how many were as expected. */
export const report = (findings: readonly Finding[]): string => {
  const open = findings.filter(({ result }) => result !== "match");
  const lines = open.flatMap(({ name, result, detail }) => [
    `${LABELS[result]}  ${name}`,
    ...detail.map((line) => `    ${line}`),
  ]);
  const count = (result: Finding["result"]): number =>
    findings.filter((finding) => finding.result === result).length;
  return [
    ...lines,
    ...(lines.length === 0 ? [] : [""]),
    `${count("match")} as expected, ${count("differs")} different, ${count("unread")} not read.`,
    "",
  ].join("\n");
};
