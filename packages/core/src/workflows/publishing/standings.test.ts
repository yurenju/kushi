// How the site stands against a published note, as it is typed in.
import { expect, test } from "vitest";
import { notePath } from "../../core/vault/vault-contract.ts";
import { done } from "../turns-testing.ts";
import { IS, NOTE, noteWith, openPublished, WAS } from "./publishing-testing.ts";
import {
  publishedPlacesOf,
  type StandingsFound,
  standingsOf,
  watchStandings,
} from "./standings.ts";

/** Looks at the note that is open, once it is known what the server has of its article. */
const watched = async (of: Awaited<ReturnType<typeof openPublished>>, at = NOTE) => {
  const { source, openNotes, remote, clock, gitBlobOf } = of;
  const path = notePath(at);
  await of.start();
  const places = publishedPlacesOf(openNotes, [path]);
  let found: StandingsFound = new Map();
  const { articles } = source.getSnapshot() ?? {};
  const [settings, files] = [of.settings(), of.linkedFiles()];
  watchStandings(
    places,
    { ...{ remote, articles, settings, files }, openNotes, clock, gitBlobOf },
    (next) => {
      found = next;
    },
  );
  await done();
  return () => standingsOf(places, found).get(path);
};

test("typed in, the note is changed half a second later, and changed back it is not any more", async () => {
  const all = await openPublished({ now: WAS });
  const standing = await watched(all);
  expect(standing()?.changed).toBe(false);
  all.type(noteWith(IS));
  await all.wait(499);
  expect(standing()?.changed).toBe(false);
  await all.wait(1);
  expect(standing()?.changed).toBe(true);
  all.type(noteWith(WAS));
  await all.wait(500);
  expect(standing()?.changed).toBe(false);
});

test("a property only the note has does not count, nor where the note is or what it is called", async () => {
  const at = "歸檔/換了名字.md";
  const all = await openPublished({ now: WAS, at });
  await all.writeElsewhere(noteWith(WAS).replace("published:", "tags: 私人\npublished:"));
  const standing = await watched(all, at);
  expect(standing()).toEqual({ changed: false, otherTitle: undefined });
});

test("not known what was sent, nor is how it stands", async () => {
  const all = await openPublished();
  all.publishing.forgetSent();
  const standing = await watched(all);
  expect(standing()).toBeUndefined();
});
