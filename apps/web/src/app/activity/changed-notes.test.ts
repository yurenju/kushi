import { expect, test } from "vitest";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { ActivityEvent } from "@kushi/core/sync/protocol.ts";
import { changedNotes } from "./changed-notes.ts";

const wrote = (path: string, reason: "edit" | "renameLinks" = "edit"): ActivityEvent => ({
  type: "write",
  path: notePath(path),
  reason,
});
const moved = (type: "moveFile" | "moveFolder", from: string, to: string): ActivityEvent => ({
  type,
  from: notePath(from),
  to: notePath(to),
});
const made = (type: "create" | "delete", path: string): ActivityEvent => ({
  type,
  kind: "file",
  path: notePath(path),
});

/** Where each note `events` changed is now, by the event's number: they are given oldest first and numbered from 1. */
const changed = (events: readonly ActivityEvent[], id: string | undefined = "mac") =>
  Object.fromEntries(
    [
      ...changedNotes(
        events
          .map((event, index) => ({
            id: String(index + 1),
            at: (index + 1) * 1000,
            actor: { kind: "device" as const, ...(id === "" ? {} : { id }) },
            event,
          }))
          .toReversed(),
      ),
    ].map(([entry, { path }]) => [entry, path]),
  );

test("a change of a note, with whose it was and when", () => {
  const entry = { id: "7", at: 5000, actor: { kind: "device" as const, id: "mac" } };
  expect(changedNotes([{ ...entry, event: wrote("a.md") }])).toEqual(
    new Map([["7", { path: "a.md", saved: { by: "mac", at: 5000 } }]]),
  );
});

test("a note renamed or moved since, with its folder too, is where it is now", () => {
  expect(
    changed([
      wrote("草稿/a.md"),
      moved("moveFile", "草稿/a.md", "草稿/b.md"),
      wrote("草稿/b.md"),
      moved("moveFolder", "草稿", "封存/草稿"),
      wrote("別的.md"),
    ]),
  ).toEqual({ 1: "封存/草稿/b.md", 3: "封存/草稿/b.md", 5: "別的.md" });
});

test("none once the note is deleted, or another is at its path", () => {
  expect(changed([wrote("a.md"), made("delete", "a.md")])).toEqual({});
  expect(
    changed([wrote("a.md"), made("delete", "a.md"), made("create", "a.md"), wrote("a.md")]),
  ).toEqual({ 4: "a.md" });
  expect(
    changed([wrote("a.md"), moved("moveFile", "a.md", "b.md"), moved("moveFile", "c.md", "a.md")]),
  ).toEqual({ 1: "b.md" });
});

test("none for a canvas, an image, the tasks, Kushi's own files, and links a rename changed", () => {
  expect(
    changed([
      wrote("板.canvas"),
      wrote("圖.png"),
      wrote(".kushi/tasks.json"),
      wrote(".kushi/說明.md"),
      wrote("a.md", "renameLinks"),
    ]),
  ).toEqual({});
});

test("none from a server that does not say who it was", () => {
  expect(changed([wrote("a.md")], "")).toEqual({});
});
