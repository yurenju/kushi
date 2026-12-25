// No content is lost, and both sides end the same, however changes, moves and
// deletes on both sides fall together with syncs whose requests fail, carried
// out by the server or not, or in the middle of which Kushi closes; each sync
// knows of those before it only what they kept. The tasks file, which is merged, has its own:
// `mirror-merge.property.test.ts`.
import * as fc from "fast-check";
import { expect, test, vi } from "vitest";
import { notePath } from "../core/vault/vault-contract.ts";
import { err, ok, panic } from "../lib/result/index.ts";
import { decodeUtf8 } from "../lib/utf8/index.ts";
import { LocalFolderFailed } from "./local-folder.ts";
import type { MemoryLocalFolder } from "./memory-local-folder.ts";
import { settleSent, syncMirror } from "./mirror.ts";
import { ServerUnreachable, type ServerVault } from "./protocol.ts";
import {
  dropExpired,
  type KeepSent,
  noSentChanges,
  parseSentChanges,
  sentChangesText,
} from "./sent-changes.ts";
import {
  deleteHere,
  deleteThere,
  onServer,
  syncedWorld,
  unwrap,
  writeHere,
  writeThere,
} from "./single-file-testing.ts";
import { copyMark } from "../core/saving/copy-mark-testing.ts";

// About a second alone, but over the default five on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const FILES = ["a.md", "b.md", "舊/a.md", "新/a.md"] as const;
const MOVES = [
  ["a.md", "b.md"],
  ["b.md", "a.md"],
  ["舊", "新"],
  ["新", "舊"],
] as const;

/** Where what is at `raw` is after a move; undefined when the move leaves it. */
const alongMove = (raw: string, [from, to]: (typeof MOVES)[number]): string | undefined =>
  raw === from || raw.startsWith(`${from}/`) ? `${to}${raw.slice(from.length)}` : undefined;

/**
 * What becomes of a change sent to the server: answered; carried out, its
 * answer lost; not carried out; or Kushi closes, it being carried out or not.
 */
const FATES = ["answered", "lost", "failed", "closedAfter", "closedBefore"] as const;
type Fate = (typeof FATES)[number];
/** Where else Kushi closes: once a sync changed a file here, or kept its state but not yet what was sent. */
const CLOSINGS = ["changedHere", "stateKept"] as const;

type Step =
  /** `again`: the content is what the file had before its last change, that being undone, else a new one. */
  | {
      readonly type: "write";
      readonly here: boolean;
      readonly file: string;
      readonly again: boolean;
    }
  | { readonly type: "delete"; readonly here: boolean; readonly file: string }
  | { readonly type: "move"; readonly here: boolean; readonly move: (typeof MOVES)[number] }
  /** One of `requests` for each change the sync sends; those after are answered. */
  | {
      readonly type: "sync";
      readonly requests: readonly Fate[];
      readonly closing: (typeof CLOSINGS)[number] | undefined;
    };

const file = fc.constantFrom(...FILES);
const here = fc.boolean();
const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({ type: fc.constant("write" as const), here, file, again: here }),
  },
  { weight: 1, arbitrary: fc.record({ type: fc.constant("delete" as const), here, file }) },
  {
    weight: 1,
    arbitrary: fc.record({
      type: fc.constant("move" as const),
      here,
      move: fc.constantFrom(...MOVES),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      type: fc.constant("sync" as const),
      requests: fc.array(fc.constantFrom(...FATES), { maxLength: 4 }),
      closing: fc.option(fc.constantFrom(...CLOSINGS), { freq: 5, nil: undefined }),
    }),
  },
);

/** One file going back and forth between a few contents, in syncs that mostly fail at a later file. */
const undoing: fc.Arbitrary<Step[]> = fc
  .array(
    fc.oneof(
      {
        weight: 3,
        arbitrary: fc
          .record({ here, again: here })
          .map((write): Step[] => [{ type: "write", file: "a.md", ...write }]),
      },
      {
        weight: 1,
        arbitrary: fc.constant<Step[]>([{ type: "delete", here: true, file: "a.md" }]),
      },
      {
        weight: 3,
        arbitrary: fc
          .constantFrom<Pick<Extract<Step, { type: "sync" }>, "requests" | "closing">>(
            { requests: ["lost"], closing: undefined },
            { requests: ["failed"], closing: undefined },
            { requests: ["answered", "failed"], closing: undefined },
            { requests: ["closedAfter"], closing: undefined },
            { requests: ["failed"], closing: "changedHere" },
          )
          .map((sync): Step[] => [
            { type: "write", here: true, file: "舊/a.md", again: false },
            { type: "sync", ...sync },
          ]),
      },
    ),
    { minLength: 8, maxLength: 16 },
  )
  .map((steps) => steps.flat());

test.each([
  ["whatever happens", fc.array(step, { maxLength: 12 }), ["failed", "closed", "copies"]],
  ["when changes are undone", undoing, ["failed", "closed", "copies", "rewritten"]],
] as const)("no content is lost, and both sides end the same, %s", async (_when, runs, meant) => {
  const seen = { failed: 0, closed: 0, copies: 0, rewritten: 0 };
  await fc.assert(
    fc.asyncProperty(runs, async (steps) => {
      const world = await syncedWorld({ "a.md": "a0", "舊/a.md": "舊0" });
      const { remote } = world;
      let { state } = world;
      /** What the folder keeps of what was sent. */
      let kept = sentChangesText(noSentChanges());
      const everHere = new Set(["a0", "舊0"]);
      const everThere = new Set(everHere);
      const textOf = (bytes: Uint8Array) => unwrap(decodeUtf8(bytes));
      const local: MemoryLocalFolder = {
        ...world.local,
        write: async (path, content, expected) => {
          everHere.add(textOf(content));
          return world.local.write(path, content, expected);
        },
      };
      /**
       * The contents each file here comes from: those it had since a sync
       * last put it there. Only these may give way to it.
       */
      const comesFrom = new Map<string, ReadonlySet<string>>();
      const cameFrom = (raw: string, texts: Iterable<string>) =>
        comesFrom.set(raw, new Set([...(comesFrom.get(raw) ?? []), ...texts]));
      for (const [raw, text] of Object.entries(local.files())) cameFrom(raw, [text]);
      /** What the phone left at each path since the last sync that got through. */
      const byPhone = new Map<string, string>();
      /** Runs once a sync changed a file here. */
      let changedHere = async (): Promise<void> => undefined;
      /** The folder as a sync has it. */
      const synced: MemoryLocalFolder = {
        ...local,
        write: async (path, content, expected) => {
          const written = await local.write(path, content, expected);
          if (written._tag === "Ok") {
            comesFrom.set(path, new Set([textOf(content)]));
            await changedHere();
          }
          return written;
        },
        rename: async (from, to, expected) => {
          const renamed = await local.rename(from, to, expected);
          if (renamed._tag === "Err") return renamed;
          for (const raw of comesFrom.keys()) if (raw.startsWith(`${from}/`)) comesFrom.delete(raw);
          for (const [raw, text] of Object.entries(local.files())) {
            if (raw.startsWith(`${to}/`)) comesFrom.set(raw, new Set([text]));
          }
          await changedHere();
          return renamed;
        },
      };
      const filesThere = async () =>
        Object.fromEntries(
          Object.entries(await onServer(remote)).filter(([, text]) => text !== "(folder)"),
        );

      /** Syncs, and checks that content only one side ever held is still on one of them. */
      const sync = async (requests: readonly Fate[], closing?: (typeof CLOSINGS)[number]) => {
        const queue = [...requests];
        const closed = Promise.withResolvers<"closed">();
        /** Kushi closes: nothing of the sync goes on. */
        const close = () => {
          closed.resolve("closed");
          return new Promise<never>(() => undefined);
        };
        changedHere = async () => (closing === "changedHere" ? close() : undefined);
        const at =
          <A extends unknown[], R>(call: (...args: A) => Promise<R>, failure: () => R) =>
          async (...args: A): Promise<R> => {
            const next = queue.shift() ?? "answered";
            if (next === "failed") return failure();
            if (next === "closedBefore") return close();
            const answer = await call(...args);
            if (next === "closedAfter") return close();
            return next === "lost" ? failure() : answer;
          };
        const unreachable = () => err(new ServerUnreachable("no answer"));
        const server: ServerVault = {
          ...remote,
          write: at(remote.write, unreachable),
          create: at(remote.create, unreachable),
          deleteFile: at(remote.deleteFile, unreachable),
          move: at(remote.move, unreachable),
        };
        const onlyHere = Object.values(local.files()).filter((text) => !everThere.has(text));
        const onlyThere = Object.values(await filesThere()).filter((text) => !everHere.has(text));

        // Once here or not, what the phone wrote gives way only to a file that comes from it.
        const phones = [...byPhone].flatMap(([raw, text]) =>
          comesFrom.get(raw)?.has(text) === true ? [] : [text],
        );
        seen.rewritten += phones.filter((text) => everHere.has(text)).length;

        const now = () => new Date(2026, 11, 10, 9, 5);
        const sent = parseSentChanges(kept) ?? panic("not what was kept");
        dropExpired(sent, state);
        const keepSent: KeepSent = async (next) => {
          kept = sentChangesText(next);
          return ok(undefined);
        };
        const report = await Promise.race([
          syncMirror({ copyMark, local: synced, remote: server, ...state, now, sent, keepSent }),
          closed.promise,
        ]);
        if (report === "closed") seen.closed += 1;
        else if (report._tag === "Ok") {
          state = report.value;
          settleSent(sent, report.value);
          seen.copies += report.value.conflictCopies.length;
        } else seen.failed += 1;
        if (report !== "closed" && closing !== "stateKept") await keepSent(sent);

        const filesNow = await filesThere();
        const there = Object.values(filesNow);
        for (const text of there) everThere.add(text);
        expect([...Object.values(local.files()), ...there]).toEqual(
          expect.arrayContaining([...onlyHere, ...onlyThere, ...phones]),
        );
        for (const [raw, text] of byPhone) {
          if ((report !== "closed" && report._tag === "Ok") || filesNow[raw] !== text)
            byPhone.delete(raw);
        }
      };

      let count = 0;
      const written = new Map([
        ["a.md", ["a0"]],
        ["舊/a.md", ["舊0"]],
      ]);
      for (const one of steps) {
        switch (one.type) {
          case "write": {
            count += 1;
            const before = written.get(one.file) ?? [];
            const again = one.again ? before.at(-2) : undefined;
            const text = again ?? `第 ${count} 版`;
            written.set(one.file, [...before, text]);
            if (one.here) {
              await writeHere(local, one.file, text);
              cameFrom(one.file, [text]);
            } else {
              await writeThere(remote, one.file, text);
              byPhone.set(one.file, text);
              everThere.add(text);
            }
            break;
          }
          case "delete": {
            const files = one.here ? local.files() : await filesThere();
            if (files[one.file] === undefined) break;
            await (one.here ? deleteHere(local, one.file) : deleteThere(remote, one.file));
            if (!one.here) byPhone.delete(one.file);
            break;
          }
          case "move": {
            // Refused when nothing is there, or something is in the way: then nothing moves.
            const [from, to] = [notePath(one.move[0]), notePath(one.move[1])];
            const moved = await (one.here
              ? local.rename(from, to, local.hashOf(from))
              : remote.asDevice("手機").move(from, to, { links: "keep" }));
            if (moved._tag === "Err") break;
            for (const raw of FILES) {
              const at = alongMove(raw, one.move);
              if (at === undefined) continue;
              if (one.here) cameFrom(at, comesFrom.get(raw) ?? []);
              else byPhone.delete(raw);
            }
            break;
          }
          case "sync":
            await sync(one.requests, one.closing);
            break;
        }
      }

      // What changed under the first, as a file skipped, is for the second.
      await sync([]);
      await sync([]);
      expect(await filesThere()).toEqual(local.files());
    }),
    { numRuns: 1000 },
  );
  // The runs did meet what they are for.
  expect(Math.min(...meant.map((what) => seen[what]))).toBeGreaterThan(50);
});

test("a device where nothing changes makes no conflict copy, nor changes a file on the server, however its syncs end", async () => {
  const cut = fc.record({
    after: fc.nat({ max: 4 }),
    closes: fc.boolean(),
    stateOnly: fc.boolean(),
  });
  const there = fc.oneof(
    fc.record({
      type: fc.constant("write" as const),
      file,
      text: fc.constantFrom("甲", "乙", "丙"),
    }),
    fc.record({ type: fc.constant("delete" as const), file }),
    fc.record({ type: fc.constant("move" as const), move: fc.constantFrom(...MOVES) }),
  );
  const seen = { cut: 0 };
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.tuple(fc.array(there, { maxLength: 4 }), cut), { minLength: 1, maxLength: 5 }),
      async (rounds) => {
        const world = await syncedWorld({ "a.md": "甲", "舊/a.md": "乙" });
        const { local, remote } = world;
        let { state } = world;
        let kept = sentChangesText(noSentChanges());
        const keepSent: KeepSent = async (next) => {
          kept = sentChangesText(next);
          return ok(undefined);
        };
        const filesThere = async () =>
          Object.fromEntries(
            Object.entries(await onServer(remote)).filter(([, text]) => text !== "(folder)"),
          );
        /** Syncs as far as the change here after `after` others, or to the end. */
        const sync = async (after: number, closes: boolean, stateOnly: boolean) => {
          const before = await filesThere();
          const closed = Promise.withResolvers<"closed">();
          let left = after;
          const cutting =
            <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
            async (...args: A) => {
              left -= 1;
              if (left >= 0) return call(...args);
              if (!closes) return err(new LocalFolderFailed("write", "gone"));
              closed.resolve("closed");
              return new Promise<never>(() => undefined);
            };
          const sent = parseSentChanges(kept) ?? panic("not what was kept");
          dropExpired(sent, state);
          const folder: MemoryLocalFolder = {
            ...local,
            write: cutting(local.write),
            deleteFile: cutting(local.deleteFile),
            rename: cutting(local.rename),
          };
          const now = () => new Date(2026, 11, 10, 9, 5);
          const report = await Promise.race([
            syncMirror({ copyMark, local: folder, remote, ...state, now, sent, keepSent }),
            closed.promise,
          ]);
          const through = report !== "closed" && report._tag === "Ok";
          if (!through) seen.cut += 1;
          expect(through ? report.value.conflictCopies : []).toEqual([]);
          if (through) {
            state = report.value;
            settleSent(sent, report.value);
          }
          // Closed once the state is kept, before what was received is cleared.
          if (report !== "closed" && !(through && stateOnly)) await keepSent(sent);
          expect(await filesThere()).toEqual(before);
        };
        for (const [changes, { after, closes, stateOnly }] of rounds) {
          for (const change of changes) {
            if (change.type === "write") await writeThere(remote, change.file, change.text);
            else if (change.type === "delete") {
              if ((await filesThere())[change.file] !== undefined) {
                await deleteThere(remote, change.file);
              }
            } else {
              const [from, to] = change.move;
              // Refused when nothing is there, or something is in the way.
              await remote.asDevice("手機").move(notePath(from), notePath(to), { links: "keep" });
            }
          }
          await sync(after, closes, stateOnly);
        }

        await sync(Infinity, false, false);

        expect(local.files()).toEqual(await filesThere());
      },
    ),
    { numRuns: 1000 },
  );
  expect(seen.cut).toBeGreaterThan(50);
});
