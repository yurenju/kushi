import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import { createManualClock } from "../../core/saving/manual-clock.ts";
import { NoticeArea } from "./notice-area.tsx";
import { createNotices, type Notices } from "./notices.ts";

const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
  document.body.replaceChildren();
});

const renderNotices = (notices: Notices, immersed: boolean) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = (now: boolean) =>
    act(() => root.render(<NoticeArea notices={notices} immersed={now} />));
  render(immersed);
  unmounts.push(() => act(() => root.unmount()));
  return { immersed: render };
};

const shownTexts = () =>
  Array.from(document.querySelectorAll(".notice-text"), (text) => text.textContent);

const conflict = { key: "kept-both", tone: "info", text: "「a」在別的地方被改過。" } as const;
const failure = { key: "failed", tone: "danger", text: "「b」沒有存進去。" } as const;

describe("notices", () => {
  test("show both kinds when not immersed", () => {
    const notices = createNotices(createManualClock());
    renderNotices(notices, false);
    act(() => {
      notices.show(conflict);
      notices.show(failure);
    });
    expect(shownTexts()).toEqual(["「a」在別的地方被改過。", "「b」沒有存進去。"]);
  });

  test("while immersed, only danger notices show", () => {
    const notices = createNotices(createManualClock());
    renderNotices(notices, true);
    act(() => {
      notices.show(conflict);
      notices.show(failure);
    });
    expect(shownTexts()).toEqual(["「b」沒有存進去。"]);
  });

  test("an info notice that came while immersed shows once immersion ends, for its few seconds", () => {
    const clock = createManualClock();
    const notices = createNotices(clock);
    const view = renderNotices(notices, true);
    act(() => notices.show(conflict));
    act(() => clock.advance(60_000));
    view.immersed(false);
    expect(shownTexts()).toEqual(["「a」在別的地方被改過。"]);
    act(() => clock.advance(60_000));
    expect(shownTexts()).toEqual([]);
  });

  test("an info notice goes after a few seconds; a danger notice stays until dismissed", () => {
    const clock = createManualClock();
    const notices = createNotices(clock);
    renderNotices(notices, false);
    act(() => {
      notices.show(conflict);
      notices.show(failure);
    });
    act(() => clock.advance(60_000));
    expect(shownTexts()).toEqual(["「b」沒有存進去。"]);
    act(() => notices.dismiss("failed"));
    expect(shownTexts()).toEqual([]);
  });

  test("are announced from a status region that is always there, without taking focus", () => {
    const notices = createNotices(createManualClock());
    renderNotices(notices, false);
    const input = document.createElement("textarea");
    document.body.append(input);
    input.focus();
    const region = document.querySelector('[role="status"]');
    expect(region?.getAttribute("aria-label")).toBe("通知");
    act(() => notices.show({ ...failure, action: { label: "再試一次", run: () => undefined } }));
    expect(region?.textContent).toBe("「b」沒有存進去。再試一次");
    expect(document.activeElement).toBe(input);
  });
});
