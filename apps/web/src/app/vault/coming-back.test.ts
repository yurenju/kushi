import { expect, test } from "vitest";
import { createComingBack } from "./coming-back.ts";

test("a check that fails by a defect does not stop the checks of later comings back", async () => {
  const comingBack = createComingBack();
  let runs = 0;
  comingBack.checkTree(async () => {
    runs += 1;
    if (runs === 1) await Promise.reject(new Error("a defect"));
  });
  await expect(comingBack.run()).rejects.toThrow("a defect");
  await comingBack.run();
  expect(runs).toBe(2);
});

test("run afresh while one is in progress, the checks run again after it; run, they do not", async () => {
  const comingBack = createComingBack();
  const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
  let runs = 0;
  comingBack.checkNote(async () => {
    runs += 1;
    await held;
  });
  const first = comingBack.run();
  const others = [comingBack.run(), comingBack.runAfresh(), comingBack.runAfresh()];
  letGo();
  await Promise.all([first, ...others]);
  expect(runs).toBe(2);
});
