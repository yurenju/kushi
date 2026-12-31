import { fileURLToPath } from "node:url";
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
    {
      code: "import { stepCanvas } from '../../core/canvas/index.ts';",
      filename: `${SRC}/workflows/canvas/canvas-store.ts`,
    },
    {
      code: "import { exceededEditLimit } from '../../sync/index.ts';",
      filename: `${SRC}/workflows/canvas/canvas-session.ts`,
    },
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
    {
      code: "import { openCanvasFile } from '../workflows/canvas/canvas-session.ts';",
      filename: `${SRC}/sync/mirror.ts`,
      errors: [{ messageId: "upward" }],
    },
    {
      code: "import { mountEditor } from '../editor/view/index.ts';",
      filename: `${SRC}/workflows/recording.ts`,
      errors: [{ messageId: "upward" }],
    },
  ],
});

// package-imports reads the real package.json files, so these paths are the repo's own.
const REPO = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
const SERVER = `${REPO}/apps/server/src/index.ts`;
const WEB = `${REPO}/apps/web/src/app/shell/shell.tsx`;
const CORE = `${REPO}/packages/core/src/core/vault/vault.ts`;

// A package's own name leads to its own src/, so the layers count there too.
tester.run("layer-imports by the package's own name", rule("layer-imports"), {
  valid: [
    {
      code: "import { ok } from '@kushi/core/lib/result/index.ts';",
      filename: `${REPO}/packages/core/src/sync/mirror.ts`,
    },
    {
      code: "import { ok } from '@kushi/core-tools/workflows/recording.ts';",
      filename: `${REPO}/packages/core/src/sync/mirror.ts`,
    },
  ],
  invalid: [
    {
      code: "import { recordingSave } from '@kushi/core/workflows/recording.ts';",
      filename: `${REPO}/packages/core/src/sync/mirror.ts`,
      errors: [
        {
          messageId: "upward",
          data: {
            from: "sync",
            to: "workflows",
            specifier: "@kushi/core/workflows/recording.ts",
          },
        },
      ],
    },
    {
      code: "export type { SavingNews } from '@kushi/core/workflows/saving-news.ts';",
      filename: `${REPO}/packages/core/src/sync/mirror.ts`,
      errors: [{ messageId: "upward" }],
    },
  ],
});

tester.run("package-imports", rule("package-imports"), {
  valid: [
    { code: "import { ok } from '@kushi/core/lib/result/index.ts';", filename: SERVER },
    // Shared tooling in the root package.json is there for every package's tests.
    { code: "import { test } from 'vitest';", filename: SERVER },
    // The Workers runtime's own modules, for packages that declare its types.
    { code: "import { DurableObject } from 'cloudflare:workers';", filename: SERVER },
    { code: "import React from 'react';", filename: WEB },
    { code: "import { createRoot } from 'react-dom/client';", filename: WEB },
    { code: "import { ok } from '@kushi/core/lib/result/index.ts';", filename: WEB },
    { code: "import { recordingSave } from '@kushi/core/workflows/recording.ts';", filename: WEB },
    { code: "import { panic } from './defect.ts';", filename: CORE },
    { code: "import { ok } from '../../lib/result/index.ts';", filename: CORE },
    // Files outside apps/ and packages/ are not inside any package.
    { code: "import React from 'react';", filename: `${REPO}/scripts/tool.ts` },
  ],
  invalid: [
    {
      code: "import React from 'react';",
      filename: SERVER,
      errors: [{ messageId: "undeclared", data: { dependency: "react", pkg: "@kushi/server" } }],
    },
    {
      code: "import { createRoot } from 'react-dom/client';",
      filename: SERVER,
      errors: [{ messageId: "undeclared" }],
    },
    {
      code: "import { mountEditor } from '@kushi/web/editor/view/index.ts';",
      filename: SERVER,
      errors: [
        { messageId: "undeclared", data: { dependency: "@kushi/web", pkg: "@kushi/server" } },
      ],
    },
    // Changing a workflow alone skips the server's tests (scripts/server-tests.ts).
    {
      code: "import { recordingSave } from '@kushi/core/workflows/recording.ts';",
      filename: SERVER,
      errors: [{ messageId: "workflow" }],
    },
    {
      code: "export type { SavingNews } from '@kushi/core/workflows/saving-news.ts';",
      filename: SERVER,
      errors: [{ messageId: "workflow" }],
    },
    {
      code: "import { mountEditor } from '../../web/src/editor/view/index.ts';",
      filename: SERVER,
      errors: [{ messageId: "outside" }],
    },
    {
      code: "const view = await import('../../web/src/editor/view/index.ts');",
      filename: SERVER,
      errors: [{ messageId: "outside" }],
    },
    {
      code: "import { mountEditor } from '../../../../../apps/web/src/editor/view/index.ts';",
      filename: CORE,
      errors: [{ messageId: "outside" }],
    },
    {
      code: "import { DurableObject } from 'cloudflare:workers';",
      filename: WEB,
      errors: [
        {
          messageId: "undeclared",
          data: { dependency: "@cloudflare/workers-types", pkg: "@kushi/web" },
        },
      ],
    },
    {
      code: "import React from 'react';",
      filename: CORE,
      errors: [{ messageId: "undeclared", data: { dependency: "react", pkg: "@kushi/core" } }],
    },
  ],
});

tester.run("no-untranslated-text", rule("no-untranslated-text"), {
  valid: [
    { code: "const label = 'Delete';" },
    { code: "const label = t(trashMessages.empty);" },
    // 註解照舊用中文也可以
    { code: "/** 新增筆記 */ const label = 'New note'; // 按鈕" },
    { code: "const typed = /^[上中下]午$/u;" },
    { code: "const text = `“${name}” …`;" },
  ],
  invalid: [
    { code: "const label = '刪除';", errors: [{ messageId: "untranslated" }] },
    { code: "const label = 'ゴミ箱';", errors: [{ messageId: "untranslated" }] },
    { code: "const label = 'サーバー';", errors: [{ messageId: "untranslated" }] },
    { code: "const text = `「${name}」`;", errors: [{ messageId: "untranslated" }] },
    {
      code: "const text = `已刪除 ${count} 篇`;",
      errors: [{ messageId: "untranslated" }],
    },
    { code: "const pair = `${name}：${value}`;", errors: [{ messageId: "untranslated" }] },
    {
      code: "const row = <p title='說明'>關閉</p>;",
      filename: `${SRC}/app/row.tsx`,
      errors: [{ messageId: "untranslated" }, { messageId: "untranslated" }],
    },
    { code: "const names = { '未命名': 1 };", errors: [{ messageId: "untranslated" }] },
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
