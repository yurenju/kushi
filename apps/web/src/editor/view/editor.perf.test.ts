import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
} from "vitest";
import { userEvent } from "vitest/browser";
import { type VaultFiles, vaultFilesOf } from "@kushi/core/core/links/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { EditorView } from "./editor.ts";
import { fixedLinkFiles } from "./link-suggestions.ts";
import {
  CLICK,
  COMPOSITION_END,
  commit,
  compose,
  KEY,
  LONG_NOTE,
  MOTION_KEY,
  mountPlain,
  mountWithImagesFor,
  PARAGRAPH,
  PASSAGE,
  PASTE,
  pasteText,
  type Place,
  placeCaretAt,
  type Scenario,
  SAMPLES,
  type Trigger,
  vaultOf,
  WARM_UP,
  workPerInput,
  WORST_CASES,
  type WorstCase,
} from "./performance-testing.ts";
import { inChromium, lineAt, mountForTest, placeCaret, showMotion, unmountAll } from "./testing.ts";

// The timing gate (#89): in the 10,000-character note, every scenario's p95
// stays under 50ms. Not a frame budget: what a millisecond buys depends on
// the machine, so the limit only catches a catastrophic regression, on any
// machine. That one input's work does not grow with the note is the
// DOM-change gate's job (editor.dom-changes.test.ts); a timing ratio between
// a long and a short note waits for #108. How the work is measured is
// explained in performance-testing.ts, and docs/agents/testing.md says which
// gate catches what.

const LIMIT_MS = 50;

// What is measured is what most people get: what folds moves.
beforeEach(() => showMotion({ slowly: false }));
afterEach(unmountAll);

/** The editor's suggestion options shown for `view`. */
const shownSuggestions = (view: EditorView): number =>
  view.element.parentElement?.querySelectorAll(".kushi-link-suggestions:popover-open [role=option]")
    .length ?? 0;

type Timed = Scenario & {
  /** The note typed into; LONG_NOTE when not given. */
  readonly note?: string;
  readonly trigger: Trigger;
  /** Runs after each sample, unmeasured. */
  readonly undo?: (view: EditorView) => Promise<unknown>;
};

/** Mounts the long note, puts the caret at `scenario.place`, and returns the p95 of `scenario.act`'s work. */
const workInLongNote = async (scenario: Timed): Promise<number> => {
  const view = await scenario.mount(scenario.note ?? LONG_NOTE);
  expect(view.text().length).toBeGreaterThanOrEqual(10_000);
  await placeCaretAt(view, scenario.place, "long");
  await scenario.prepare?.(view);
  const { undo } = scenario;
  return workPerInput(
    view,
    scenario.trigger,
    () => scenario.act(view),
    undo === undefined ? undefined : () => undo(view),
  );
};

describe.runIf(inChromium)(
  "in a 10,000-character note, one input's work stays under the limit",
  () => {
    test("typing at the start", async () => {
      expect(
        await workInLongNote({
          mount: mountPlain(),
          place: { at: "start" },
          trigger: KEY,
          act: () => userEvent.keyboard("a"),
        }),
      ).toBeLessThan(LIMIT_MS);
    });

    test("typing in the middle", async () => {
      expect(
        await workInLongNote({
          mount: mountPlain(),
          place: PARAGRAPH,
          trigger: KEY,
          act: () => userEvent.keyboard("a"),
        }),
      ).toBeLessThan(LIMIT_MS);
    });

    test("typing at the end", async () => {
      expect(
        await workInLongNote({
          mount: mountPlain(),
          place: { at: "end" },
          trigger: KEY,
          act: () => userEvent.keyboard("a"),
        }),
      ).toBeLessThan(LIMIT_MS);
    });

    test("ending a composition", async () => {
      expect(
        await workInLongNote({
          mount: mountPlain(),
          place: PARAGRAPH,
          trigger: COMPOSITION_END,
          act: async () => {
            await compose("ㄅ");
            await compose("筆");
            await commit("筆");
          },
        }),
      ).toBeLessThan(LIMIT_MS);
    });

    test("a line break", async () => {
      expect(
        await workInLongNote({
          mount: mountPlain(),
          place: PARAGRAPH,
          trigger: KEY,
          act: () => userEvent.keyboard("{Enter}"),
        }),
      ).toBeLessThan(LIMIT_MS);
    });

    test("pasting a passage", async () => {
      let pasteInto: { view: EditorView; before: number } | undefined;
      expect(
        await workInLongNote({
          mount: mountPlain(),
          place: PARAGRAPH,
          prepare: async (view) => {
            pasteInto = { view, before: view.text().length };
          },
          trigger: PASTE,
          act: (view) => pasteText(view, PASSAGE),
        }),
      ).toBeLessThan(LIMIT_MS);
      // Every paste inserted the passage, so the work measured was real.
      const { view, before } = pasteInto ?? panic("the note was never mounted");
      expect(view.text().length - before).toBe((WARM_UP + SAMPLES) * PASSAGE.length);
    });

    test("a key typed after [[", async () => {
      const files = vaultOf(1_000);
      expect(
        await workInLongNote({
          mount: mountPlain({ linkFiles: fixedLinkFiles(files) }),
          place: PARAGRAPH,
          prepare: async (view) => {
            // userEvent writes a literal `[` as `[[`.
            await userEvent.keyboard("[[[[");
            expect(shownSuggestions(view)).toBe(10);
          },
          trigger: KEY,
          act: async (view) => {
            await userEvent.keyboard("m");
            expect(shownSuggestions(view)).toBe(10);
          },
          undo: () => userEvent.keyboard("{Backspace}"),
        }),
      ).toBeLessThan(LIMIT_MS);
    });

    // A note full of images (#81): typing never reloads them.

    test("typing in a note full of images", async () => {
      expect(
        await workInLongNote({
          mount: mountWithImagesFor,
          // The second paragraph, below the heading's image and the first paragraph's.
          place: { inSection: 7, column: 20 },
          trigger: KEY,
          act: () => userEvent.keyboard("a"),
        }),
      ).toBeLessThan(LIMIT_MS);
    });

    test("typing on a line with an image among its text", async () => {
      expect(
        await workInLongNote({
          mount: mountWithImagesFor,
          place: { inSection: 1, column: 2 },
          trigger: KEY,
          act: () => userEvent.keyboard("a"),
        }),
      ).toBeLessThan(LIMIT_MS);
    });
  },
);

// The worst cases (#90), in their long notes: one line or one block as large
// as it gets. A timing ratio between the long and the short note waits for #108.

describe.runIf(inChromium)("in the worst cases, one key's work stays under the limit", () => {
  const typing = ({ long, caret }: WorstCase, place: Place = caret): Timed => ({
    note: long,
    mount: mountPlain(),
    place,
    trigger: KEY,
    act: () => userEvent.keyboard("a"),
  });

  test("in the middle of a line of several thousand characters", async () => {
    expect(await workInLongNote(typing(WORST_CASES.longLine))).toBeLessThan(LIMIT_MS);
  });

  test("in a list five levels deep", async () => {
    expect(await workInLongNote(typing(WORST_CASES.nesting))).toBeLessThan(LIMIT_MS);
  });

  test("in a quote three levels deep", async () => {
    const { nesting } = WORST_CASES;
    expect(await workInLongNote(typing(nesting, nesting.quoteCaret))).toBeLessThan(LIMIT_MS);
  });

  test("going down from a long paragraph into a table, and through a long cell", async () => {
    const long = "長文字".repeat(500);
    const view = mountForTest(
      `${"一段文字。\n".repeat(2000)}${long}\n| a |\n|---|\n| ${long} |\n| b |`,
    );
    const line = 2000;
    for (const place of [
      { line, column: long.length },
      { line: line + 3, column: long.length + 2 },
    ]) {
      await placeCaret(view, place.line, place.column);
      const work = await workPerInput(
        view,
        MOTION_KEY,
        async () => {
          await userEvent.keyboard("{ArrowDown}");
          expect(view.state().selection.focus.line).toBeGreaterThan(place.line);
        },
        () => placeCaret(view, place.line, place.column),
      );
      expect(work).toBeLessThan(LIMIT_MS);
    }
  });

  test("in a cell in the middle of a hundred-row table", async () => {
    expect(await workInLongNote(typing(WORST_CASES.table))).toBeLessThan(LIMIT_MS);
  });

  test("in a paragraph with a link or bold every few characters", async () => {
    expect(await workInLongNote(typing(WORST_CASES.denseInline))).toBeLessThan(LIMIT_MS);
  });

  test("in the middle of a thousand-line code block", async () => {
    expect(await workInLongNote(typing(WORST_CASES.codeBlock))).toBeLessThan(LIMIT_MS);
  });
});

// What folds is worked out anew for each edit, over the whole note.

describe.runIf(inChromium)("in a note of 3,000 lines of headings and lists", () => {
  const FOLDING_NOTE = Array.from(
    { length: 300 },
    (_, index) =>
      `${"#".repeat((index % 3) + 1)} 第 ${index} 節\n\n一段文字。\n\n- 一\n  - 二\n    - 三\n- [ ] 四\n  1. 五\n`,
  ).join("\n");
  /** A heading in the middle of it. */
  const LINE = 1_500;
  /**
   * For what hides thousands of lines at once. Most of it is the browser
   * taking each of them off the page, 51 to 65ms on CI's slower machines:
   * past LIMIT_MS with nothing wrong (#728).
   */
  const MANY_LINES_LIMIT_MS = 2 * LIMIT_MS;

  const mounted = async () => {
    const view = await mountPlain()(FOLDING_NOTE);
    expect(view.state().note.lines[LINE]?.text).toMatch(/^#+ /);
    return view;
  };

  test("a key typed stays under the limit", async () => {
    const view = await mounted();
    await placeCaret(view, LINE + 2, 2);
    const type = () => userEvent.keyboard("a");
    expect(await workPerInput(view, KEY, type)).toBeLessThan(LIMIT_MS);
  });

  test("folding a heading stays under the limit", async () => {
    const view = await mounted();
    await placeCaret(view, 2, 0);
    const toggle = lineAt(view, LINE).querySelector("button") ?? panic("no toggle");
    toggle.focus();
    const press = () => userEvent.keyboard("{Enter}");
    expect(await workPerInput(view, CLICK, press)).toBeLessThan(LIMIT_MS);
  });

  test("in one list of 3,000 items under one, a key typed stays under the limit and folding it under twice that", async () => {
    const items = Array.from({ length: 3_000 }, (_, index) => {
      const mark = ["- 項目", "- [ ] 任務", "1. 第幾"][index % 3] ?? "";
      return `${"  ".repeat((index % 4) + 1)}${mark} ${index}`;
    });
    const view = await mountPlain()(["- 全部", ...items].join("\n"));
    await placeCaret(view, LINE, 12);
    const type = () => userEvent.keyboard("a");
    expect(await workPerInput(view, KEY, type)).toBeLessThan(LIMIT_MS);
    await placeCaret(view, 0, 4);
    (lineAt(view, 0).querySelector("button") ?? panic("no toggle")).focus();
    const press = () => userEvent.keyboard("{Enter}");
    const unfold = async () => view.folding()?.unfoldAll?.();
    expect(await workPerInput(view, CLICK, press, unfold)).toBeLessThan(MANY_LINES_LIMIT_MS);
  });

  test("folding all of it stays under twice the limit", async () => {
    const view = await mounted();
    const button = document.createElement("button");
    onTestFinished(() => button.remove());
    button.addEventListener("click", () => view.folding()?.foldAll?.());
    document.body.append(button);
    button.focus();
    const press = () => userEvent.keyboard("{Enter}");
    const unfold = async () => view.folding()?.unfoldAll?.();
    const work = await workPerInput(view, CLICK, press, unfold);
    expect(work).toBeLessThan(MANY_LINES_LIMIT_MS);
  });
});

// The link suggestions with 10,000 or 100,000 files listed (#75): only the
// 50ms limit. The first letter after `[[` matches almost every name, so the
// search grows with the vault by design (ADR 0006); past the limit is the
// sign to build the two-letter index. The note is a short one, so what grows
// with the vault is what is measured.

/** Mounts a one-line note with `files` listed, the caret after `[[m`. */
const mountTypingLink = async (files: VaultFiles): Promise<EditorView> => {
  const view = mountForTest("短的筆記，一行字而已。", {
    linkFiles: fixedLinkFiles(files),
  });
  await placeCaret(view, 0, 3);
  // userEvent writes a literal `[` as `[[`.
  await userEvent.keyboard("[[[[m");
  expect(shownSuggestions(view)).toBe(10);
  return view;
};

describe.runIf(inChromium).each([10_000, 100_000])(
  "with %i files, a key typed after [[ stays under the limit",
  (count) => {
    // Made for these tests only and let go after them, so the other tests never pay for its memory.
    let files: VaultFiles = vaultFilesOf([]);
    beforeAll(() => {
      files = vaultOf(count);
    });
    afterAll(() => {
      files = vaultFilesOf([]);
    });

    test("the first letter after [[, which most names hold", async () => {
      const view = await mountTypingLink(files);
      await userEvent.keyboard("{Backspace}");
      const work = await workPerInput(
        view,
        KEY,
        async () => {
          await userEvent.keyboard("m");
          expect(shownSuggestions(view)).toBe(10);
        },
        () => userEvent.keyboard("{Backspace}"),
      );
      expect(work).toBeLessThan(LIMIT_MS);
    });

    test("narrowing what is typed", async () => {
      const view = await mountTypingLink(files);
      const work = await workPerInput(
        view,
        KEY,
        async () => {
          await userEvent.keyboard("e");
          expect(shownSuggestions(view)).toBe(10);
        },
        // Back to `[[m` before the next sample.
        () => userEvent.keyboard("{Backspace}"),
      );
      expect(work).toBeLessThan(LIMIT_MS);
    });

    test("deleting what is typed", async () => {
      const view = await mountTypingLink(files);
      await userEvent.keyboard("e");
      const work = await workPerInput(
        view,
        KEY,
        async () => {
          await userEvent.keyboard("{Backspace}");
          expect(shownSuggestions(view)).toBe(10);
        },
        () => userEvent.keyboard("e"),
      );
      expect(work).toBeLessThan(LIMIT_MS);
    });

    test("a name nothing matches", async () => {
      const view = await mountTypingLink(files);
      const work = await workPerInput(
        view,
        KEY,
        async () => {
          await userEvent.keyboard("q");
          expect(shownSuggestions(view)).toBe(0);
        },
        () => userEvent.keyboard("{Backspace}"),
      );
      expect(work).toBeLessThan(LIMIT_MS);
    });
  },
);
