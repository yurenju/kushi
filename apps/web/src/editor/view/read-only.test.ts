import { afterEach, describe, expect, test } from "vitest";
import { vaultFilesOf } from "@kushi/core/core/links/index.ts";
import { COFFEE_CUP_PNG } from "@kushi/core/core/vault/sample-images.ts";
import { createSampleVault, SAMPLE_NOTE } from "@kushi/core/core/vault/sample-vault.ts";
import { ok, panic } from "@kushi/core/lib/result/index.ts";
import { readOnlyNote } from "./read-only.ts";
import { mountForTest, unmountAll } from "./testing.ts";

afterEach(async () => {
  await unmountAll();
  document.body.replaceChildren();
});

const mount = () => {
  const root = document.createElement("div");
  document.body.append(root);
  return { root, note: readOnlyNote(root) };
};
const linesOf = (root: Element) =>
  Array.from(root.querySelectorAll<HTMLElement>(".kushi-line")).filter(
    (line) => line.offsetParent !== null,
  );
const textsOf = (root: Element) => linesOf(root).map((line) => line.innerText.trim());

describe("a note to be read only", () => {
  test("looks as the editor draws it, folded callouts included", () => {
    const { root, note } = mount();
    note.show(SAMPLE_NOTE);
    const { element } = mountForTest(SAMPLE_NOTE);
    const kinds = (each: Element) =>
      linesOf(each).map(({ dataset, innerText }) => [dataset["kind"], innerText]);
    expect(kinds(root)).toEqual(kinds(element));
    expect(root.querySelectorAll("[data-folded]")).toHaveLength(1);
  });

  test("asked to, shows what the note folds", () => {
    const { root, note } = mount();
    note.show("> [!tip]- 摺起來\n> 內容\n", { unfolded: true });
    expect(textsOf(root)).toContain("內容");
    expect(root.querySelectorAll("[data-folded]")).toHaveLength(0);
  });

  test("nothing in it can be pressed, edited or reached with Tab", () => {
    const { root, note } = mount();
    note.show("> [!tip]- 摺起來\n> 內容\n\n```\n程式\n```\n\n- [ ] 事情\n");
    expect(root.isContentEditable).toBe(false);
    expect(root.querySelector("button:enabled, a, [tabindex], [contenteditable=true]")).toBeNull();
    const [toggle] = root.querySelectorAll("button");
    toggle?.click();
    expect(textsOf(root)).not.toContain("> 內容");
  });

  test("never shows the ID of a task a line is linked to", () => {
    const { root, note } = mount();
    note.show("- [x] 買票 ^t-abc123\n");
    expect(root.textContent).toContain("買票");
    expect(root.textContent).not.toContain("t-abc123");
  });

  test("draws the section asked for, or all of a note that lacks it", () => {
    const { root, note } = mount();
    const text = "# 一\n甲\n> [!tip]- 摺\n> 藏\n\n# 二\n> [!note]- 也摺\n> 也藏\n乙\n";
    note.show(text, { section: "#二" });
    expect(textsOf(root)).toEqual(["二", "也摺", "乙"]);
    note.show(text, { section: "#沒有" });
    expect(textsOf(root)).toContain("甲");
  });

  test("draws only the lines asked for of a long note", () => {
    const { root, note } = mount();
    note.show(Array.from({ length: 5000 }, (_, line) => `第 ${line} 行`).join("\n"), { lines: 40 });
    expect(linesOf(root)).toHaveLength(40);
  });

  test("a byte order mark hides no frontmatter", () => {
    const { root, note } = mount();
    note.show("\uFEFF---\ntitle: 甲\n---\n內容");
    expect(linesOf(root)[0]?.dataset["kind"]).toBe("frontmatter");
  });

  test("shows its images once given where from, keeps them as it changes, and lets go of them", async () => {
    const listed = await createSampleVault().listTree();
    const files = vaultFilesOf(listed._tag === "Ok" ? listed.value : panic("not listed"));
    const { root, note } = mount();
    const reads: string[] = [];
    note.show("![[咖啡杯.png]]");
    note.showImages({
      notePath: files.targets.find(({ path }) => path === "README.md")?.path ?? panic("no README"),
      files: { current: () => files, onChange: () => () => {} },
      read: async (path) => {
        reads.push(path);
        return ok(COFFEE_CUP_PNG);
      },
    });
    await expect.poll(() => root.querySelector("img")?.naturalWidth).toBe(160);
    const image = root.querySelector("img");
    note.show("新的一行\n![[咖啡杯.png]]");
    expect(root.querySelector("img")).toBe(image);
    expect(reads).toEqual(["附件/咖啡杯.png"]);
    const url = image?.src ?? "";
    note.destroy();
    await expect
      .poll(() =>
        fetch(url).then(
          () => "kept",
          () => "gone",
        ),
      )
      .toBe("gone");
  });
});
