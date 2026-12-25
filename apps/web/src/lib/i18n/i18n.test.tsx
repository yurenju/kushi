import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { defineMessages } from "@kushi/core/lib/i18n/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { rich, setInterface, t } from "./index.ts";
import { showIn } from "./testing.ts";

const messages = defineMessages("testing", {
  help: { about: "{file} is a file", en: "Read {file} or <ask>ask for help</ask>." },
});

test("tests start in Traditional Chinese, and one can go on in another language", async () => {
  expect([t.language(), document.documentElement.lang]).toEqual(["zh-Hant", "zh-Hant"]);
  await showIn("ja");
  expect([t.language(), document.documentElement.lang]).toEqual(["ja", "ja"]);
});

test("rich puts elements into a sentence where its translation has them", async () => {
  const container = document.createElement("div");
  const warned = vi.spyOn(console, "error");
  const show = () =>
    act(async () =>
      createRoot(container).render(
        <p>
          {rich(messages.help, {
            file: <code>a.md</code>,
            ask: (text) => <a href="/help">{text}</a>,
          })}
        </p>,
      ),
    );
  setInterface({ language: "en", texts: {} });
  await show();
  expect(container.innerHTML).toBe(
    '<p>Read <code>a.md</code> or <a href="/help">ask for help</a>.</p>',
  );
  // Of keys, which nobody who writes a message is to think of.
  expect(warned.mock.calls.filter(([text]) => String(text).includes("key"))).toEqual([]);
  warned.mockRestore();
});

test("t in a module's constant, before the language is known, says what to do instead", async () => {
  // The module anew, as it is while the app's code loads.
  const url = new URL("./index.ts?anew", import.meta.url).href;
  const anew: unknown = await import(/* @vite-ignore */ url);
  const early = isRecord(anew) ? anew["t"] : undefined;
  if (typeof early !== "function") panic("the module has no t");
  expect(() => Reflect.apply(early, undefined, [messages.help])).toThrow(
    /call t\(\) where it is shown/,
  );
});
