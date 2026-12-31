// Images dropped on a note from the computer with Shift held: stored as WebP
// (轉成 WebP) in place of what they were.
import { afterEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import type { WebpConverter } from "../adapters/webp-converter.ts";
import { fakeWebpConverter, isWebp, photo, picture } from "../adapters/webp-testing.ts";
import { mouse } from "../editor/view/testing.ts";
import {
  dragFiles,
  drawnIn,
  dropFiles,
  dropLine,
  dropWithShift,
  GREEN,
  imageFile,
  noticesShown,
  pasteFiles,
  RED,
} from "./note-images-testing.ts";
import { renderApp, showOnPhone, unmountApps } from "./testing.tsx";
import { filesOf, SETTINGS } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

const NOTE = "旅行/散步.md";

const open = async (
  options: { readonly files?: Record<string, string>; readonly converter?: WebpConverter } = {},
) => {
  const clock = createManualClock(new Date(2026, 11, 31, 9));
  const vault = createMemoryVault({
    name: "筆記庫",
    files: { [NOTE]: "一\n二\n", ...options.files },
  });
  await renderApp(`/n/${NOTE}`, fakeVaultSource({ start: { _tag: "Ready", vault } }), {
    clock,
    ...(options.converter === undefined ? {} : { webpConverter: options.converter }),
  });
  await expect.poll(() => document.querySelectorAll(".kushi-line").length).toBeGreaterThan(1);
  const saved = () => {
    clock.advance(3000);
    return vault.textOf(NOTE);
  };
  const assets = async () =>
    (await filesOf(vault)).filter((path) => path.includes("assets")).toSorted();
  const bytes = async (path: string) => {
    const read = await vault.readBytes(notePath(path));
    return read._tag === "Ok" ? read.value : panic(`${path} is not there`);
  };
  return { vault, saved, assets, bytes };
};

/** The middle of the first line. */
const first = () => {
  const line = document.querySelector(".kushi-line") ?? panic("no line");
  const { left, top, height } = line.getBoundingClientRect();
  return { x: left + 40, y: top + height / 2 };
};
const jpeg = (name: string, bytes: Uint8Array<ArrayBuffer>) =>
  new File([bytes], name, { type: "image/jpeg" });
const hint = () => document.querySelector(".drop-hint")?.textContent;

describe("let go of with Shift held", () => {
  test("a photo is stored as a WebP only, scaled down and upright, and linked as that", async () => {
    const { saved, assets, bytes } = await open();
    dropWithShift(first(), jpeg("海邊.JPG", photo(3000, 1500, 6)));
    await expect.poll(assets).toEqual(["旅行/assets/海邊.webp"]);
    await expect.poll(saved).toBe("一\n![[海邊.webp]]\n二\n");
    const { size, colourAt } = await picture(await bytes("旅行/assets/海邊.webp"));
    expect(size).toEqual({ width: 1280, height: 2560 });
    expect([colourAt(0.9, 0.5), colourAt(0.1, 0.5)]).toEqual(["red", "blue"]);
    expect(noticesShown()).toEqual([]);
  });

  test("three at once are all converted, but a GIF is stored as it is", async () => {
    const { saved, assets, bytes } = await open();
    const gif = new File([GREEN], "動.gif", { type: "image/gif" });
    dropWithShift(first(), imageFile("a.png"), gif, jpeg("b.jpg", photo(400, 300)));
    await expect
      .poll(assets)
      .toEqual(["旅行/assets/a.webp", "旅行/assets/b.webp", "旅行/assets/動.gif"]);
    await expect.poll(saved).toBe("一\n![[a.webp]]\n![[動.gif]]\n![[b.webp]]\n二\n");
    expect(isWebp(await bytes("旅行/assets/a.webp"))).toBe(true);
    expect(isWebp(await bytes("旅行/assets/b.webp"))).toBe(true);
    expect(await bytes("旅行/assets/動.gif")).toEqual(GREEN);
  });

  test("it is as large as the vault's settings have it by then", async () => {
    const { vault, assets, bytes } = await open();
    const settings = { version: 1, changedAt: "2026-12-20T09:00:00.000Z" };
    vault.writeOutside(SETTINGS, JSON.stringify({ ...settings, images: { maxEdge: 320 } }));
    dropWithShift(first(), jpeg("a.jpg", photo(640, 480)));
    await expect.poll(assets).toEqual(["旅行/assets/a.webp"]);
    const { size } = await picture(await bytes("旅行/assets/a.webp"));
    expect(size).toEqual({ width: 320, height: 240 });
  });

  test("one no smaller for it is stored as it was, under its own name, and nothing is said", async () => {
    const converter = fakeWebpConverter((image) => new Blob([image, "x"], { type: "image/webp" }));
    const { saved, assets, bytes } = await open({ converter });
    dropWithShift(first(), imageFile("a.png"));
    await expect.poll(assets).toEqual(["旅行/assets/a.png"]);
    await expect.poll(saved).toBe("一\n![[a.png]]\n二\n");
    expect(await bytes("旅行/assets/a.png")).toEqual(RED);
    expect(noticesShown()).toEqual([]);
  });

  test("one that cannot be converted is stored as it was, and it says which", async () => {
    const converter = fakeWebpConverter((image) =>
      image.size === GREEN.length ? undefined : new Blob(["webp"], { type: "image/webp" }),
    );
    const { saved, assets } = await open({ converter });
    const other = imageFile("好.png", new Uint8Array([...RED, 0]));
    dropWithShift(first(), imageFile("壞.png", GREEN), other);
    await expect.poll(assets).toEqual(["旅行/assets/壞.png", "旅行/assets/好.webp"].toSorted());
    await expect.poll(saved).toBe("一\n![[壞.png]]\n![[好.webp]]\n二\n");
    await expect
      .poll(noticesShown)
      .toEqual([expect.stringMatching(/^1 張圖片轉不成 WebP，已存原檔：壞\.png/)]);
  });

  test("in a browser that cannot, it is stored as it is, with no hint", async () => {
    const converter = { ...fakeWebpConverter(() => undefined), isAvailable: () => false };
    const { assets } = await open({ converter });
    dragFiles("dragover", first(), [imageFile("a.png")], true);
    expect(dropLine()).not.toBeNull();
    expect(hint()).toBeUndefined();
    dropWithShift(first(), imageFile("a.png"));
    await expect.poll(assets).toEqual(["旅行/assets/a.png"]);
    expect(noticesShown()).toEqual([]);
  });

  test("in the phone layout too", async () => {
    await showOnPhone();
    const { assets } = await open();
    dropWithShift(first(), imageFile("a.png"));
    await expect.poll(assets).toEqual(["旅行/assets/a.png"]);
  });
});

test("let go of without Shift, or pasted, it is stored as it is", async () => {
  const { assets } = await open();
  dropFiles(first(), imageFile("a.png"));
  await expect.poll(assets).toEqual(["旅行/assets/a.png"]);
  const { x, y } = first();
  await mouse.click(x, y);
  pasteFiles([imageFile("b.png", GREEN)]);
  await expect.poll(assets).toEqual(["旅行/assets/a.png", "旅行/assets/b.png"]);
});

test("while it is converted the image is there and typing goes on; then nothing moves, and the server never had the original", async () => {
  const converting = Promise.withResolvers<Blob>();
  const webp = new Blob([new Uint8Array(10)], { type: "image/webp" });
  const { filesOnServer, onServer, clock } = await openWithPhone(
    { "散步.md": "一\n\n二\n" },
    "/n/散步.md",
    new Date(2026, 11, 31, 9),
    { webpConverter: fakeWebpConverter(() => converting.promise) },
  );
  await expect.poll(() => document.querySelectorAll(".kushi-line").length).toBeGreaterThan(2);
  dropWithShift(first(), imageFile("a.png"));
  await expect.poll(() => drawnIn()).toHaveLength(1);
  const { x, y } = first();
  await mouse.click(x, y);
  await userEvent.keyboard("{End}接著寫");
  const [image] = drawnIn();
  const at = image?.getBoundingClientRect();
  expect((await filesOnServer()).filter((path) => path.includes("assets"))).toEqual([]);
  converting.resolve(webp);
  await expect
    .poll(async () => (await filesOnServer()).filter((path) => path.includes("assets")))
    .toEqual(["assets/a.webp"]);
  await expect
    .poll(async () => {
      clock.advance(3000);
      return (await onServer(notePath("散步.md")))?.text;
    })
    .toBe("一接著寫\n![[a.webp]]\n\n二\n");
  expect(drawnIn()).toEqual([image]);
  expect(image?.getBoundingClientRect()).toEqual(at);
});

describe("beside the pointer", () => {
  test("it says what letting go comes to, as Shift is held and let go of, until dragged away or dropped", async () => {
    const { assets } = await open();
    const files = [imageFile("a.png")];
    dragFiles("dragenter", first(), files);
    expect(hint()).toBe("存原檔按住 Shift 轉成 WebP");
    dragFiles("dragover", first(), files, true);
    expect(hint()).toBe("轉成 WebP放開 Shift 存原檔");
    dragFiles("dragover", first(), files);
    expect(hint()).toBe("存原檔按住 Shift 轉成 WebP");
    // Dragged away, or called off with Esc.
    dragFiles("dragleave", first(), files);
    expect(hint()).toBeUndefined();
    dropFiles(first(), ...files);
    expect(hint()).toBeUndefined();
    await expect.poll(assets).toHaveLength(1);
  });

  test("it says nothing of kinds that are not converted, unless there is one that is", async () => {
    await open();
    const gif = new File([GREEN], "a.gif", { type: "image/gif" });
    const svg = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    dragFiles("dragover", first(), [gif, svg]);
    expect(dropLine()).not.toBeNull();
    expect(hint()).toBeUndefined();
    dragFiles("dragover", first(), [gif, imageFile("b.png")]);
    expect(hint()).toContain("存原檔");
  });

  test("it stays within the window", async () => {
    await open();
    const pane = document.querySelector(".pane") ?? panic("no pane");
    const { right, bottom } = pane.getBoundingClientRect();
    dragFiles("dragover", { x: right - 2, y: bottom - 2 }, [imageFile("a.png")]);
    const box = document.querySelector(".drop-hint")?.getBoundingClientRect();
    expect(box?.right).toBeLessThanOrEqual(window.innerWidth);
    expect(box?.bottom).toBeLessThanOrEqual(window.innerHeight);
  });
});
