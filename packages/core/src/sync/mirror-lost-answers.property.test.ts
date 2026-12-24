// No content is lost, and both sides end the same, however changes, moves and
// deletes on both sides fall together with syncs whose requests fail, carried
// out by the server or not. The tasks file, which is merged, has its own:
// `mirror-merge.property.test.ts`.
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { notePath } from "../core/vault/vault-contract.ts";
import { err } from "../lib/result/index.ts";
import { decodeUtf8 } from "../lib/utf8/index.ts";
import type { MemoryLocalFolder } from "./memory-local-folder.ts";
import { settleSent, syncMirror } from "./mirror.ts";
import { ServerUnreachable, type ServerVault } from "./protocol.ts";
import { noSentChanges } from "./sent-changes.ts";
import {
  deleteHere,
  deleteThere,
  onServer,
  syncedWorld,
  unwrap,
  writeHere,
  writeThere,
} from "./single-file-testing.ts";

const FILES = ["a.md", "b.md", "舊/a.md", "新/a.md"] as const;
const MOVES = [
  ["a.md", "b.md"],
  ["b.md", "a.md"],
  ["舊", "新"],
  ["新", "舊"],
] as const;

type Step =
  /** `again`: the content is one there was before, as when a change is undone, else a new one. */
  | {
      readonly type: "write";
      readonly here: boolean;
      readonly file: string;
      readonly again: boolean;
    }
  | { readonly type: "delete"; readonly here: boolean; readonly file: string }
  | { readonly type: "move"; readonly here: boolean; readonly move: (typeof MOVES)[number] }
  /** One of `requests` for each change the sync sends; those after are answered. */
  | { readonly type: "sync"; readonly requests: readonly ("answered" | "lost" | "failed")[] };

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
      requests: fc.array(fc.constantFrom("answered" as const, "lost" as const, "failed" as const), {
        maxLength: 4,
      }),
    }),
  },
);

test("no content is lost, and both sides end the same", async () => {
  const seen = { failed: 0, copies: 0 };
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 12 }), async (steps) => {
      const world = await syncedWorld({ "a.md": "a0", "舊/a.md": "舊0" });
      const { remote } = world;
      let { state } = world;
      const sent = noSentChanges();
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
      const filesThere = async () =>
        Object.fromEntries(
          Object.entries(await onServer(remote)).filter(([, text]) => text !== "(folder)"),
        );

      /** Syncs, and checks that content only one side ever held is still on one of them. */
      const sync = async (requests: readonly ("answered" | "lost" | "failed")[]) => {
        const queue = [...requests];
        const at =
          <A extends unknown[], R>(call: (...args: A) => Promise<R>, failure: () => R) =>
          async (...args: A): Promise<R> => {
            const next = queue.shift() ?? "answered";
            if (next === "failed") return failure();
            const answer = await call(...args);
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

        const now = () => new Date(2026, 11, 10, 9, 5);
        const synced = await syncMirror({ local, remote: server, ...state, now, sent });
        if (synced._tag === "Ok") {
          state = synced.value;
          settleSent(sent, synced.value);
          seen.copies += synced.value.conflictCopies.length;
        } else seen.failed += 1;

        const there = Object.values(await filesThere());
        for (const text of there) everThere.add(text);
        expect([...Object.values(local.files()), ...there]).toEqual(
          expect.arrayContaining([...onlyHere, ...onlyThere]),
        );
      };

      let count = 0;
      const written = ["a0", "舊0"];
      for (const one of steps) {
        switch (one.type) {
          case "write": {
            count += 1;
            const text = one.again ? (written[count % written.length] ?? "a0") : `第 ${count} 版`;
            written.push(text);
            if (one.here) await writeHere(local, one.file, text);
            else {
              await writeThere(remote, one.file, text);
              everThere.add(text);
            }
            break;
          }
          case "delete": {
            const files = one.here ? local.files() : await filesThere();
            if (files[one.file] === undefined) break;
            await (one.here ? deleteHere(local, one.file) : deleteThere(remote, one.file));
            break;
          }
          case "move": {
            // Refused when nothing is there, or something is in the way: then nothing moves.
            const [from, to] = [notePath(one.move[0]), notePath(one.move[1])];
            await (one.here
              ? local.rename(from, to, local.hashOf(from))
              : remote.asDevice("手機").move(from, to, { links: "keep" }));
            break;
          }
          case "sync":
            await sync(one.requests);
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
  expect(Math.min(...Object.values(seen))).toBeGreaterThan(50);
});
