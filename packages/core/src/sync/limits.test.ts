import { expect, test } from "vitest";
import { inSizeUnit } from "./limits.ts";

test("a size is in powers of 1000, as the limits are set, in the largest unit it fills", () => {
  expect(
    [6, 999, 1000, 12_000, 1_500_000, 100_000_000, 2_000_000_000, 5e15].map(inSizeUnit),
  ).toEqual([
    { value: 6, unit: "B" },
    { value: 999, unit: "B" },
    { value: 1, unit: "KB" },
    { value: 12, unit: "KB" },
    { value: 1.5, unit: "MB" },
    { value: 100, unit: "MB" },
    { value: 2, unit: "GB" },
    { value: 5000, unit: "TB" },
  ]);
});
