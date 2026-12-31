// The rules GitHub Actions leaves to whoever writes the workflows
// (docs/security.md, GitHub).
import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n");

/** The text of the job `name` in a workflow, without the jobs around it. */
const job = (workflow: string, name: string): string =>
  new RegExp(`^  ${name}:\\n((?:(?:    .*|\\s*)\\n)*)`, "m").exec(workflow)?.[1] ?? "";

test("every action is pinned to a commit, with its version in a comment", () => {
  const files = globSync(".github/{workflows,actions}/**/*.yml");
  const uses = files.flatMap((file) =>
    read(file)
      .split("\n")
      .flatMap((line, at) => (/^\s*(?:- )?uses:/.test(line) ? [{ file, line, at: at + 1 }] : [])),
  );
  expect(uses.length).toBeGreaterThan(0);
  const loose = uses
    .filter(({ line }) => !/uses:\s+(?:\.\/\S+|\S+@[0-9a-f]{40} # v\d+\.\d+\.\d+)$/.test(line))
    .map(({ file, line, at }) => `${file}:${at}  ${line.trim()}`);
  expect(
    loose,
    "Write `uses: owner/action@<40-character commit> # v1.2.3`: a tag can be moved to other code",
  ).toEqual([]);
});

test("the job main asks for waits for what the deploy waits for, and never counts as skipped", () => {
  const workflow = read(".github/workflows/check.yml");
  const gate = job(workflow, "required");
  const needs = (text: string): string | undefined => /^    needs: (.*)$/m.exec(text)?.[1];

  expect(needs(gate)).toBe("[check, chromium]");
  expect(needs(job(workflow, "deploy"))).toBe(needs(gate));
  // Without it GitHub skips the job when a needed one fails, and a skipped
  // job passes for the rule on main.
  expect(gate).toMatch(/^    if: always\(\)$/m);
  for (const needed of ["check", "chromium"]) {
    expect(gate).toContain(`"\${{ needs.${needed}.result }}" = success`);
  }
});
