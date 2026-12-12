import { afterEach, expect, test } from "vitest";
import { localVaultSource } from "./local-vault-source.ts";

afterEach(async () => {
  await (
    await navigator.storage.getDirectory()
  )
    .removeEntry("picked", { recursive: true })
    .catch(() => undefined);
});

const pickedFolder = async () =>
  (await navigator.storage.getDirectory()).getDirectoryHandle("picked", { create: true });

test("a browser without showDirectoryPicker cannot open a folder", async () => {
  expect((await localVaultSource({ showDirectoryPicker: undefined }).start())._tag).toBe(
    "Unsupported",
  );
});

test("a browser with showDirectoryPicker starts with no vault open", async () => {
  const source = localVaultSource({ showDirectoryPicker: pickedFolder });
  expect((await source.start())._tag).toBe("NoVault");
});

test("opening asks for a folder to read and write, and opens it as the vault", async () => {
  const asked: unknown[] = [];
  const source = localVaultSource({
    showDirectoryPicker: async (options) => {
      asked.push(options);
      return pickedFolder();
    },
  });
  const opened = await source.open();
  expect(asked).toEqual([{ mode: "readwrite" }]);
  expect(opened._tag === "Ok" && opened.value._tag === "Opened" && opened.value.vault.name).toBe(
    "picked",
  );
});

test("cancelling the picker is not an error", async () => {
  const source = localVaultSource({
    showDirectoryPicker: () => Promise.reject(new DOMException("cancelled", "AbortError")),
  });
  expect(await source.open()).toEqual({ _tag: "Ok", value: { _tag: "Cancelled" } });
});

test("any other failure of the picker is OpenFailed", async () => {
  const source = localVaultSource({
    showDirectoryPicker: () => Promise.reject(new DOMException("no", "SecurityError")),
  });
  const opened = await source.open();
  expect(opened._tag === "Err" && opened.error._tag).toBe("OpenFailed");
});
