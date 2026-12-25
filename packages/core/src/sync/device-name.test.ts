import { expect, test } from "vitest";
import { browserIn, browserOnSystem, deviceNameOf } from "./device-name.ts";

const CHROME = { browser: "Chrome", system: "macOS" };

test("the stored form is the one grants have had from the start", () => {
  expect(browserOnSystem(CHROME)).toBe("macOS 上的 Chrome");
  expect(deviceNameOf("Kushi", browserOnSystem(CHROME))).toBe("Kushi · macOS 上的 Chrome");
  expect(deviceNameOf("Kushi", undefined)).toBe("Kushi");
});

test("a stored device gives its app, browser and system back", () => {
  expect(browserIn("macOS 上的 Chrome")).toEqual({ ...CHROME, client: undefined });
  expect(browserIn("Kushi · macOS 上的 Chrome")).toEqual({ ...CHROME, client: "Kushi" });
  expect(browserIn("A · B · macOS 上的 Chrome")).toEqual({ ...CHROME, client: "A · B" });
});

test("a device without both is left as it is", () => {
  for (const stored of ["Kushi", "Kushi · iOS", "Pebble relay", ""]) {
    expect(browserIn(stored)).toBeUndefined();
  }
});
