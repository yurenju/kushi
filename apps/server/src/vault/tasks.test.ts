import { expect, test } from "vitest";
import { addedTaskOf } from "./tasks.ts";

test("an added task kept before tasks had descriptions still answers, at no version", () => {
  const kept = { id: "a", title: "訂旅館", status: "open", day: null };
  expect(addedTaskOf(JSON.stringify(kept))).toEqual({ ...kept, description: "", version: "" });
});
