// Who may look into the trash (垃圾桶) over the Worker's own routes: what a
// Kushi app is told of a deleted file, and every other client is not. What
// the operations do is in the protocol contract.
import { env } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, test } from "vitest";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { apiPaths, HASH_HEADER } from "@kushi/core/sync/http-server-vault.ts";
import { call, createIntegrationKey } from "../access/testing.ts";
import { mcpClient, registerMcpClient } from "../mcp/testing.ts";
import { api, authorize, type Browser, createVault, signedInOwner } from "../oauth/testing.ts";

const ALL = { access: "write", vaults: "all" } as const;
const WORDS = "只有 Kushi app 看得到";

let owner: Browser;
let token = "";
let vault = "";
/** The ID of the one file in the trash. */
let id = "";

beforeEach(async () => {
  await reset();
  owner = await signedInOwner();
  token = (await authorize(owner, ALL)).access_token;
  vault = await createVault(token, "日記本");
  const stub = env.VAULT.get(env.VAULT.idFromName(vault));
  const made = await stub.create(notePath("a.md"), encodeUtf8(WORDS));
  const version = made._tag === "Ok" ? made.value.version : panic("The note was not made.");
  await stub.deleteFile(notePath("a.md"), version);
  id = (await stub.trash())[0]?.id ?? panic("The trash is empty.");
});

describe("a deleted file", () => {
  test("is told of to a Kushi app with its first words, and read by it", async () => {
    const listed = await api(token, "GET", apiPaths.trash(vault, { openings: true }));
    expect(await listed.json()).toMatchObject({ files: [{ id, path: "a.md", opening: WORDS }] });

    const read = await api(token, "GET", apiPaths.trashed(vault, id));
    expect(read.status).toBe(200);
    expect(await read.text()).toBe(WORDS);
    expect(read.headers.get(HASH_HEADER)).toMatch(/^[0-9a-f]{64}$/);
  });

  test("is listed for an MCP client as before, without its words, and not read by it", async () => {
    const agent = (await authorize(owner, ALL, await registerMcpClient())).access_token;

    const listed = await (
      await api(agent, "GET", apiPaths.trash(vault, { openings: true }))
    ).text();
    expect(listed).toContain('"a.md"');
    expect(listed).not.toContain("opening");
    const read = await api(agent, "GET", apiPaths.trashed(vault, id));
    expect([read.status, await read.json()]).toEqual([403, { error: "forbidden" }]);

    const client = await mcpClient(agent);
    const tool = await client.callTool({ name: "list_trash", arguments: { vault } });
    expect(JSON.stringify(tool)).toContain("a.md");
    expect(JSON.stringify(tool)).not.toContain(WORDS);
  });

  test("is neither listed for nor read by an integration key", async () => {
    const { key } = await createIntegrationKey(owner, {
      name: "key",
      vaults: "all",
      abilities: ["read", "write"],
    });
    for (const path of [apiPaths.trash(vault), apiPaths.trashed(vault, id)]) {
      const response = await call(key, "GET", path);
      expect([response.status, await response.json()]).toEqual([403, { error: "forbidden" }]);
    }
  });

  test("that is not in the trash is a 404 not_in_trash", async () => {
    for (const gone of ["no-such-file", "999", ""]) {
      const response = await api(token, "GET", apiPaths.trashed(vault, gone));
      expect([response.status, await response.json()]).toEqual([404, { error: "not_in_trash" }]);
    }
  });
});
