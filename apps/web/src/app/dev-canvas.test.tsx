import { afterEach, describe, expect, test } from "vitest";
import { SAMPLE_CANVAS_PATH } from "@kushi/core/core/vault/sample-canvas.ts";
import { createSampleVault } from "@kushi/core/core/vault/sample-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { mouse } from "../editor/view/testing.ts";
import { renderApp, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const open = async () => {
  const source = fakeVaultSource({ start: { _tag: "Ready", vault: createSampleVault() } });
  const { router } = await renderApp(`/n/${SAMPLE_CANVAS_PATH}`, source);
  await expect.poll(() => globalThis.kushiDevCanvas).toBeDefined();
  return { router, canvas: globalThis.kushiDevCanvas ?? panic("no kushiDevCanvas") };
};

describe("kushiDevCanvas, the canvas on screen for agents in dev", () => {
  test("only reads: the snapshot can be sent as JSON, and the check finds nothing", async () => {
    const { canvas } = await open();
    await canvas.settled();
    await canvas.loaded("picture");
    const snapshot = canvas.snapshot();
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    expect(snapshot.cards.find(({ id }) => id === "picture")?.content).toBe("shown");
    expect(canvas.check()).toEqual([]);
    expect(Object.keys(canvas).toSorted()).toEqual([
      "check",
      "loaded",
      "rectOf",
      "settled",
      "snapshot",
      "toClient",
    ]);
  });

  test("says where to point the real mouse", async () => {
    const { canvas } = await open();
    await canvas.settled();
    const { x, y, width, height } = canvas.rectOf("note");
    await mouse.click(x + width / 2, y + height / 2);
    const [selected] = canvas.snapshot().cards.filter((card) => card.selected);
    expect(selected?.id).toBe("note");
    const corner = canvas.toClient({ x: 110, y: -220 });
    expect(corner.x).toBeCloseTo(x);
    expect(corner.y).toBeCloseTo(y);
  });

  test("is gone with the canvas", async () => {
    const { router } = await open();
    await router.navigate({ to: "/" });
    await expect.poll(() => "kushiDevCanvas" in globalThis).toBe(false);
  });
});
