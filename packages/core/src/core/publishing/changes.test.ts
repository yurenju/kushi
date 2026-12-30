import { describe, expect, it } from "vitest";
import { repoChanges } from "./changes.ts";

const TO = "posts/walk/content.md";
const CAT = "posts/walk/assets/cat.png";
const DOG = "posts/walk/assets/dog.png";

/** What sending these files changes in a repo with `there`, each as its blob by path. */
const changes = (
  files: Readonly<Record<string, string>>,
  sent: Readonly<Record<string, string>> | "unknown" | "never",
  there: Readonly<Record<string, string>>,
  agreed?: string,
) =>
  repoChanges({
    files: Object.entries(files).map(([path, blob]) => ({ path, blob })),
    last:
      sent === "never"
        ? undefined
        : {
            files:
              sent === "unknown"
                ? undefined
                : Object.entries(sent).map(([path, blob]) => ({ path, blob })),
          },
    there: (path) => there[path],
    agreed,
  });
/** The state of what is asked about. */
const stateOf = (asked: ReturnType<typeof changes>) =>
  asked._tag === "ChangedElsewhere" ? asked.about.state : "none";

describe("sent for the first time", () => {
  it("needs a free place, but for an image that is there already", () => {
    expect(changes({ [TO]: "a", [CAT]: "c" }, "never", { [CAT]: "c" })).toEqual({
      _tag: "Changes",
      write: [TO],
      remove: [],
    });
    expect(changes({ [TO]: "a" }, "never", { [TO]: "a" })).toEqual({
      _tag: "Occupied",
      paths: [TO],
    });
  });
});

describe("sent again", () => {
  it("writes what differs, and takes away what is used no more", () => {
    expect(
      changes(
        { [TO]: "b", [DOG]: "d" },
        { [TO]: "a", [CAT]: "c" },
        { [TO]: "a", [CAT]: "c", "posts/walk/content.ja.md": "j" },
      ),
    ).toEqual({ _tag: "Changes", write: [TO, DOG], remove: [CAT] });
  });

  it("changes nothing where all is there already, whoever put it there", () => {
    const nothing = { _tag: "Changes", write: [], remove: [] };
    expect(changes({ [TO]: "b" }, { [TO]: "a" }, { [TO]: "b" })).toEqual(nothing);
    expect(changes({ [TO]: "b" }, "unknown", { [TO]: "b" })).toEqual(nothing);
    // Someone took away an image used no more.
    expect(changes({ [TO]: "a" }, { [TO]: "a", [CAT]: "c" }, { [TO]: "a" })).toEqual(nothing);
  });

  it("never writes over a file that is not Kushi's, whatever is agreed to", () => {
    expect(
      changes({ [TO]: "b", [DOG]: "d" }, { [TO]: "a" }, { [TO]: "x", [DOG]: "theirs" }, "any"),
    ).toEqual({ _tag: "Occupied", paths: [DOG] });
    expect(changes({ [TO]: "b" }, { [TO]: "a" }, { [TO]: "" })).toEqual({
      _tag: "Occupied",
      paths: [TO],
    });
  });

  it.each([
    ["the article changed", { [TO]: "x", [CAT]: "c" }, [TO], false],
    ["an image used no more changed", { [TO]: "a", [CAT]: "x" }, [CAT], false],
    ["the article is gone", { [CAT]: "c" }, [TO], true],
  ])("asks when %s", (_, there, paths, gone) => {
    const asked = changes({ [TO]: "b" }, { [TO]: "a", [CAT]: "c" }, there);
    expect(asked).toMatchObject({ _tag: "ChangedElsewhere", about: { paths, gone, known: true } });
  });

  it("asks about all there is where it is not known what was sent", () => {
    expect(
      changes({ [TO]: "b", [CAT]: "c", [DOG]: "d" }, "unknown", { [TO]: "x", [CAT]: "y" }),
    ).toMatchObject({
      _tag: "ChangedElsewhere",
      about: { paths: [TO, CAT], gone: false, known: false },
    });
    expect(changes({ [TO]: "b" }, "unknown", {})).toMatchObject({
      about: { paths: [TO], gone: true, known: false },
    });
  });

  it("goes on once that is agreed to, and asks again when it is not what it was", () => {
    const asked = changes({ [TO]: "b" }, { [TO]: "a" }, { [TO]: "x" });
    const agreed = stateOf(asked);
    expect(changes({ [TO]: "b" }, { [TO]: "a" }, { [TO]: "x" }, agreed)).toEqual({
      _tag: "Changes",
      write: [TO],
      remove: [],
    });
    const changedAgain = changes({ [TO]: "b" }, { [TO]: "a" }, { [TO]: "y" }, agreed);
    expect(changedAgain).toMatchObject({ _tag: "ChangedElsewhere" });
    expect(stateOf(changedAgain)).not.toBe(agreed);
  });
});
