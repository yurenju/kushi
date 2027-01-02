import { describe, expect, test } from "vitest";
import {
  back,
  choose,
  type Going,
  goLeft,
  goRight,
  levels,
  type LookingAround,
  openOrClose,
  rowsIn,
  settled,
  step,
  unfolded,
  up,
} from "./looking-around.ts";
import { addTask, changeTask, emptyTasksFile, type TasksFile } from "./task.ts";
import { type TasksForDay, tasksForDay } from "./tasks-for-day.ts";

const TODAY = "2027-01-02";
const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 9, minute));
/** A file with a task made for each, a minute after the last, its title its ID. */
const fileOf = (...made: readonly (readonly [title: string, parent?: string])[]): TasksFile =>
  made.reduce(
    (file, [title, parent = null], index) =>
      addTask(
        file,
        { id: title, title, day: null, parent },
        { at: at(index), changeId: `made-${title}` },
      ),
    emptyTasksFile,
  );
const finish = (file: TasksFile, id: string) =>
  changeTask(file, id, { status: "done" }, { at: at(50), changeId: `done-${id}` });

const moving = finish(
  fileOf(
    ["搬家"],
    ["打包廚房", "搬家"],
    ["買紙箱", "打包廚房"],
    ["包碗盤", "打包廚房"],
    ["丟掉舊的", "打包廚房"],
    ["改地址", "搬家"],
    ["打包衣服"],
  ),
  "丟掉舊的",
);

/** What is typed, and what is done after it, one after another. */
const looking = (start: LookingAround, query: string, file = moving) => {
  const all = tasksForDay(file, TODAY, TODAY);
  const look = { all, found: all.search(query) };
  let now = start;
  return {
    look,
    does: (...acts: readonly ((of: typeof look, now: LookingAround) => Going)[]) => {
      const by = acts.map((act) => {
        const going = act(look, now);
        now = going.to;
        return going.by;
      });
      return by.at(-1);
    },
    /** The rows, each under what it is in, `>` before the chosen one. */
    get rows() {
      return shownIn(look, now);
    },
    get now() {
      return now;
    },
  };
};
const shownIn = (
  look: { readonly all: TasksForDay; readonly found: ReturnType<TasksForDay["search"]> },
  now: LookingAround,
) => {
  const rows = rowsIn(look, now).map(
    ({ task, depth, isOpen }) =>
      `${task.id === now.chosen ? ">" : ""}${"  ".repeat(depth)}${task.id}${isOpen ? " ▾" : ""}`,
  );
  return now.chosen === null ? [">＋", ...rows] : rows;
};

const down = (look: Parameters<typeof step>[0], now: LookingAround) => step(look, now, 1);
const over = (look: Parameters<typeof step>[0], now: LookingAround) => step(look, now, -1);

describe("unfolded in place (on a computer)", () => {
  test("what is typed is to be added until one is chosen; the ends are the ends", () => {
    const kitchen = looking(unfolded, "打包");
    expect(kitchen.rows).toEqual([">＋", "打包衣服", "打包廚房"]);
    expect(kitchen.does(goRight)).toBe(undefined);
    expect(kitchen.does(goLeft)).toBe(undefined);
    kitchen.does(over);
    expect(kitchen.rows[0]).toBe(">＋");
    kitchen.does(down, down, down);
    expect(kitchen.rows).toEqual(["打包衣服", ">打包廚房"]);
  });

  test("→ unfolds those still to do under it, then goes in; ← goes out, then folds", () => {
    const kitchen = looking(unfolded, "廚房");
    expect(kitchen.does(down, goRight)).toBe("open");
    expect(kitchen.rows).toEqual([">打包廚房 ▾", "  買紙箱", "  包碗盤"]);
    expect(kitchen.does(goRight)).toBe("stay");
    expect(kitchen.rows).toEqual(["打包廚房 ▾", ">  買紙箱", "  包碗盤"]);
    // Nothing is under it.
    expect(kitchen.does(goRight)).toBe(undefined);
    expect(kitchen.does(goLeft)).toBe("stay");
    expect(kitchen.does(goLeft)).toBe("close");
    expect(kitchen.rows).toEqual([">打包廚房"]);
  });

  test("← on a subtask found shows its parent over it, with those beside it; folded, all is as it was", () => {
    const boxes = looking(unfolded, "紙箱");
    expect(boxes.does(down, goLeft)).toBe("open");
    expect(boxes.rows).toEqual(["打包廚房 ▾", ">  買紙箱", "  包碗盤"]);
    boxes.does(goLeft, goLeft);
    expect(boxes.rows).toEqual([">買紙箱"]);
  });

  test("↑ goes on up from there, and folding each comes back down", () => {
    const boxes = looking(unfolded, "紙箱");
    boxes.does(down, goLeft, (look, now) => up(look, now, "打包廚房"));
    expect(boxes.rows).toEqual(["搬家 ▾", ">  打包廚房 ▾", "    買紙箱", "    包碗盤", "  改地址"]);
    boxes.does((look, now) => openOrClose(look, now, "搬家"));
    expect(boxes.rows).toEqual([">買紙箱"]);
  });

  test("folding one in the middle leaves what it is in as it is", () => {
    const file = fileOf(["搬家"], ["廚房", "搬家"], ["廚房紙箱", "廚房"], ["碗", "廚房"]);
    const kitchen = looking(unfolded, "廚房", file);
    expect(kitchen.rows).toEqual([">＋", "廚房", "廚房紙箱"]);
    kitchen.does(
      (look, now) => up(look, now, "廚房紙箱"),
      (look, now) => up(look, now, "廚房"),
    );
    expect(kitchen.rows).toEqual(["搬家 ▾", ">  廚房 ▾", "    廚房紙箱", "    碗"]);
    kitchen.does((look, now) => openOrClose(look, now, "廚房"));
    expect(kitchen.rows).toEqual(["搬家 ▾", "  廚房", ">廚房紙箱"]);
  });

  test("one task is listed once, wherever it was found", () => {
    const both = looking(unfolded, "打包");
    // 打包衣服 is under nothing: 打包廚房 goes under 搬家.
    both.does((look, now) => up(look, now, "打包廚房"));
    expect(both.rows).toEqual(["打包衣服", "搬家 ▾", ">  打包廚房", "  改地址"]);

    const file = fileOf(["買菜"], ["買蔥", "買菜"], ["買蒜", "買菜"]);
    const shop = looking(unfolded, "買", file);
    expect(shop.rows).toEqual([">＋", "買蒜", "買蔥", "買菜"]);
    shop.does((look, now) => openOrClose(look, now, "買菜"));
    expect(shop.rows).toEqual([">買菜 ▾", "  買蔥", "  買蒜"]);
    shop.does((look, now) => openOrClose(look, now, "買菜"));
    expect(shop.rows).toEqual(["買蒜", "買蔥", ">買菜"]);
    // Its parent was found too.
    shop.does((look, now) => up(look, now, "買蔥"));
    expect(shop.rows).toEqual(["買菜 ▾", ">  買蔥", "  買蒜"]);
    shop.does(goLeft, goLeft);
    expect(shop.rows).toEqual(["買蒜", ">買蔥", "買菜"]);
  });

  test("back folds all at once, the one chosen or what it came from still chosen", () => {
    const boxes = looking(unfolded, "紙箱");
    expect(boxes.does(back)).toBe(undefined);
    boxes.does(down, goLeft, (look, now) => up(look, now, "打包廚房"), goLeft, goLeft);
    expect(boxes.rows[0]).toBe(">搬家 ▾");
    expect(boxes.does(back)).toBe("close");
    expect(boxes.rows).toEqual([">買紙箱"]);
    expect(boxes.does(back)).toBe(undefined);

    const kitchen = looking(unfolded, "廚房");
    kitchen.does(down, goRight, goRight, back);
    expect(kitchen.rows).toEqual([">打包廚房"]);
  });

  test("what is above a finished parent cannot be shown, and a finished one is no choice", () => {
    const file = finish(moving, "打包廚房");
    const boxes = looking(unfolded, "紙箱", file);
    expect(boxes.does(down, goLeft)).toBe(undefined);
    expect(rowsIn(boxes.look, boxes.now)).toMatchObject([
      { above: "搬家 / 打包廚房", canGoUp: false },
    ]);
  });
});

describe("one level at a time (in the phone layout)", () => {
  test("a level is the parent and what is under it; back is to the list seen before", () => {
    const kitchen = looking(levels, "打包");
    expect(kitchen.does(down, down, goRight)).toBe("open");
    expect(kitchen.rows).toEqual(["打包廚房", ">  買紙箱", "  包碗盤"]);
    expect(kitchen.does(back)).toBe("close");
    expect(kitchen.rows).toEqual(["打包衣服", ">打包廚房"]);
    expect(kitchen.does(back)).toBe(undefined);
  });

  test("gone up from a result, back is to the results, not to a parent", () => {
    const boxes = looking(levels, "紙箱");
    boxes.does(down, (look, now) => up(look, now, "買紙箱"));
    expect(boxes.rows).toEqual(["打包廚房", ">  買紙箱", "  包碗盤"]);
    boxes.does((look, now) => up(look, now, "打包廚房"));
    expect(boxes.rows).toEqual(["搬家", ">  打包廚房", "  改地址"]);
    expect(boxes.does(goLeft)).toBe("close");
    expect(boxes.rows).toEqual(["打包廚房", ">  買紙箱", "  包碗盤"]);
    boxes.does(goLeft);
    expect(boxes.rows).toEqual([">買紙箱"]);
  });

  test("nothing chosen before, what is typed is to be added again after it", () => {
    const boxes = looking(levels, "紙箱");
    boxes.does((look, now) => up(look, now, "買紙箱"), back);
    expect(boxes.rows).toEqual([">＋", "買紙箱"]);
  });

  test("the list gone back to is scrolled as it was", () => {
    const kitchen = looking(levels, "廚房");
    kitchen.does((look, now) => openOrClose(look, now, "打包廚房", 37));
    expect(kitchen.now).toMatchObject({ _tag: "Levels", before: [{ of: null, scrolled: 37 }] });
  });

  test("a subtask with its own goes a level further, the parent over them does not", () => {
    const home = looking(levels, "搬家");
    home.does(down, goRight);
    expect(rowsIn(home.look, home.now).map(({ task, goesIn }) => [task.id, goesIn])).toEqual([
      ["搬家", false],
      ["打包廚房", true],
      ["改地址", false],
    ]);
    home.does(goRight);
    expect(home.rows[0]).toBe("打包廚房");
    expect(home.now).toMatchObject({ of: "打包廚房", before: [{ of: null }, { of: "搬家" }] });
  });
});

test("one finished or gone meanwhile: what it was in is as far as it can be shown", () => {
  const file = finish(moving, "打包廚房");
  const all = tasksForDay(file, TODAY, TODAY);
  const after = { all, found: all.search("紙箱") };
  const phone = looking(levels, "紙箱");
  phone.does(down, (look, now) => up(look, now, "買紙箱"));
  expect(shownIn(after, settled(after, phone.now))).toEqual([">買紙箱"]);
  const computer = looking(unfolded, "紙箱");
  computer.does(down, goLeft);
  expect(shownIn(after, settled(after, computer.now))).toEqual([">買紙箱"]);
  const gone = { all, found: [] };
  expect(settled(gone, choose(computer.now, "買紙箱")).chosen).toBe(null);
});
