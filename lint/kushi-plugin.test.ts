import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it, test } from "vitest";
import plugin from "./kushi-plugin.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();
const rule = (name: string): Parameters<RuleTester["run"]>[1] =>
  plugin.rules[name] ?? expect.unreachable(`rule ${name} is not registered`);

const SRC = "/repo/src";

tester.run("no-throw", rule("no-throw"), {
  valid: [
    {
      code: "export const panic = (message) => { throw new Error(message); };",
      filename: `${SRC}/lib/result/defect.ts`,
    },
    {
      code: "export function unreachable(value) { throw new Error(String(value)); }",
      filename: `${SRC}/lib/result/defect.ts`,
    },
  ],
  invalid: [
    {
      code: "const store = { panic() { throw new Error('x'); } };",
      filename: `${SRC}/core/store.ts`,
      errors: [{ messageId: "noThrow" }],
    },
    {
      code: "const load = () => { throw new Error('missing'); };",
      errors: [{ messageId: "noThrow" }],
    },
    { code: "function parse() { throw 'bad'; }", errors: [{ messageId: "noThrow" }] },
    {
      code: "class Store { save() { throw new Error('x'); } }",
      errors: [{ messageId: "noThrow" }],
    },
  ],
});

tester.run("no-try-catch", rule("no-try-catch"), {
  valid: [
    {
      code: "export const tryCatch = (run, onThrow) => { try { return run(); } catch (e) { return onThrow(e); } };",
      filename: `${SRC}/lib/result/boundary.ts`,
    },
    {
      code: "export async function fromPromise(p, f) { try { return await p; } catch (e) { return f(e); } }",
      filename: `${SRC}/lib/result/boundary.ts`,
    },
    "function cleanup(run, done) { try { run(); } finally { done(); } }",
  ],
  invalid: [
    {
      code: "const tryCatch = (run) => { try { return run(); } catch { return null; } };",
      filename: `${SRC}/core/helpers.ts`,
      errors: [{ messageId: "noTryCatch" }],
    },
    {
      code: "const read = () => { try { return JSON.parse(text); } catch { return null; } };",
      errors: [{ messageId: "noTryCatch" }],
    },
  ],
});

tester.run("layer-imports", rule("layer-imports"), {
  valid: [
    { code: "import { ok } from '../lib/result/index.ts';", filename: `${SRC}/core/vault.ts` },
    {
      code: "import { vault } from '../../core/vault.ts';",
      filename: `${SRC}/editor/view/view.ts`,
    },
    { code: "import { App } from './app/App.tsx';", filename: `${SRC}/main.tsx` },
    { code: "import React from 'react';", filename: `${SRC}/core/vault.ts` },
    { code: "import { x } from './sibling.ts';", filename: `${SRC}/editor/core/doc.ts` },
  ],
  invalid: [
    {
      code: "import { App } from '../app/App.tsx';",
      filename: `${SRC}/core/vault.ts`,
      errors: [
        { messageId: "upward", data: { from: "core", to: "app", specifier: "../app/App.tsx" } },
      ],
    },
    {
      code: "import type { View } from '../view/view.ts';",
      filename: `${SRC}/editor/core/doc.ts`,
      errors: [{ messageId: "upward" }],
    },
    {
      code: "export { thing } from '../core/thing.ts';",
      filename: `${SRC}/lib/index.ts`,
      errors: [{ messageId: "upward" }],
    },
    {
      code: "const view = await import('../editor/view/view.ts');",
      filename: `${SRC}/core/lazy.ts`,
      errors: [{ messageId: "upward" }],
    },
  ],
});

describe("rule messages", () => {
  test.each(Object.entries(plugin.rules))(
    "%s says how to fix it and links its doc",
    (_, { meta }) => {
      const messages = Object.values(meta?.messages ?? {});
      expect(messages).not.toHaveLength(0);
      for (const message of messages) {
        expect(message).toMatch(/docs\/agents\/[\w-]+\.md/);
        expect(message).toMatch(/instead|Move|return `err|call `panic/);
      }
    },
  );
});
