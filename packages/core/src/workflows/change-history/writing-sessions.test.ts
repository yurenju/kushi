import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import type { HistoryVersion } from "../../sync/protocol.ts";
import {
  chosenBy,
  comparedOf,
  sessionDaysOf,
  versionMadeBy,
  writingSessionsOf,
} from "./writing-sessions.ts";

const MAC = { kind: "device", id: "g1", name: "Kushi · Chrome on macOS" } as const;
/** Another device by the same name. */
const OTHER_MAC = { ...MAC, id: "g2" };
const KEY = { kind: "integrationKey", id: "key:1", name: "Claude" } as const;

const at = (day: number, hours: number, minutes: number) =>
  new Date(2027, 0, day, hours, minutes).getTime();

/** Versions as the server lists them, newest first, from ones given oldest first. */
const versions = (
  ...made: readonly (readonly [id: string, savedAt: number, actor?: HistoryVersion["actor"]])[]
): HistoryVersion[] =>
  made
    .map(([id, savedAt, actor]) => ({
      id,
      savedAt,
      hash: `hash of ${id}`,
      ...(actor === undefined ? {} : { actor }),
    }))
    .toReversed();

const idsOf = (list: readonly HistoryVersion[]) =>
  writingSessionsOf(list).map((session) => session.versions.map(({ id }) => id));

describe("a writing session (一次寫作)", () => {
  test("is versions of one device saved less than 30 minutes after one another, however long in all", () => {
    expect(
      idsOf(
        versions(["a", at(1, 14, 0), MAC], ["b", at(1, 14, 29), MAC], ["c", at(1, 14, 58), MAC]),
      ),
    ).toEqual([["c", "b", "a"]]);
  });

  test("ends at exactly 30 minutes without a save", () => {
    expect(idsOf(versions(["a", at(1, 14, 0), MAC], ["b", at(1, 14, 30), MAC]))).toEqual([
      ["b"],
      ["a"],
    ]);
  });

  test("is cut in two by another device or key, even one of the same name", () => {
    expect(
      idsOf(
        versions(
          ["a", at(1, 14, 0), MAC],
          ["b", at(1, 14, 5), KEY],
          ["c", at(1, 14, 10), MAC],
          ["d", at(1, 14, 15), OTHER_MAC],
        ),
      ),
    ).toEqual([["d"], ["c"], ["b"], ["a"]]);
  });

  test("is one version alone, where there is only one", () => {
    expect(idsOf(versions(["a", at(1, 14, 0), MAC]))).toEqual([["a"]]);
    expect(idsOf([])).toEqual([]);
  });
});

describe("what is compared", () => {
  const list = versions(
    ["a", at(1, 9, 0), MAC],
    ["b", at(1, 14, 0), MAC],
    ["c", at(1, 14, 10), MAC],
    ["d", at(1, 21, 0), KEY],
  );
  const ids = (chosen: Parameters<typeof comparedOf>[1], against: "before" | "now") => {
    const compared = comparedOf(list, chosen, against);
    return [compared.from?.id, compared.to.id];
  };
  const chosen = (id: string, alone = false) => {
    return chosenBy(list, { id, alone }) ?? panic(`nothing chosen by ${id}`);
  };

  test("a session with the version before it began", () => {
    expect(ids(chosen("c"), "before")).toEqual(["a", "c"]);
  });

  test("a session with the note now, from its last version", () => {
    expect(ids(chosen("c"), "now")).toEqual(["c", "d"]);
  });

  test("a version alone with the one before it, in its session or not", () => {
    expect(ids(chosen("c", true), "before")).toEqual(["b", "c"]);
    expect(ids(chosen("b", true), "before")).toEqual(["a", "b"]);
  });

  test("the first version with nothing", () => {
    expect(ids(chosen("a"), "before")).toEqual([undefined, "a"]);
  });

  test("a session is found by any of its versions, as more are saved in it", () => {
    expect(chosen("b").versions.map(({ id }) => id)).toEqual(["c", "b"]);
    expect(chosenBy(list, { id: "gone", alone: false })).toBeUndefined();
    expect(chosenBy(list, undefined)?.versions.map(({ id }) => id)).toEqual(["d"]);
  });
});

describe("the version an entry of the activity log is about", () => {
  const list = versions(
    ["a", at(1, 14, 0), MAC],
    ["b", at(1, 14, 9), MAC],
    ["c", at(1, 14, 12), KEY],
    ["d", at(1, 14, 20), MAC],
  );

  test("is the first its device saved no earlier than it: the entry's save may have been written over since", () => {
    expect(versionMadeBy(list, { by: "g1", at: at(1, 14, 3) })?.id).toBe("b");
    expect(versionMadeBy(list, { by: "g1", at: at(1, 14, 9) })?.id).toBe("b");
    expect(versionMadeBy(list, { by: "key:1", at: at(1, 14, 12) })?.id).toBe("c");
  });

  test("is none when nothing that device saved can hold it", () => {
    expect(versionMadeBy(list, { by: "g1", at: at(1, 14, 21) })).toBeUndefined();
    expect(versionMadeBy(list, { by: "g9", at: at(1, 14, 0) })).toBeUndefined();
    // A version is written over for ten minutes at most: a later one is of another save.
    expect(versionMadeBy(list, { by: "g1", at: at(1, 13, 50) })).toBeUndefined();
  });
});

test("the list goes day by day, each session on the day it ended", () => {
  const list = versions(
    ["a", at(1, 9, 0), MAC],
    ["b", at(1, 23, 50), MAC],
    ["c", at(2, 0, 10), MAC],
    ["d", at(2, 9, 0), KEY],
  );
  expect(
    sessionDaysOf(list).map(({ day, sessions }) => [
      day,
      sessions.map((session) => session.versions.map(({ id }) => id)),
    ]),
  ).toEqual([
    ["2027-01-02", [["d"], ["c", "b"]]],
    ["2027-01-01", [["a"]]],
  ]);
});
