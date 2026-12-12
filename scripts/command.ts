// Spawning commands from scripts and hooks so they run on Windows too.
// There `pnpm` and the tools in node_modules/.bin are `.cmd` shims, and Node
// only runs a `.cmd` file through a shell (spawning it directly fails with
// ENOENT or EINVAL).
import path from "node:path";

export type SpawnPlan = {
  readonly command: string;
  readonly args: readonly string[];
  readonly shell: boolean;
};

// cmd.exe treats these specially, so an argument that holds any of them is quoted.
const NEEDS_QUOTES = /[\s&|<>^()%!,;"]/;

const quote = (arg: string): string => (NEEDS_QUOTES.test(arg) ? `"${arg}"` : arg);

/**
 * How to spawn `command` with `args`. On Windows it becomes one command line
 * run by the shell: joining the arguments ourselves avoids Node's DEP0190
 * warning for `args` with `shell: true`. Arguments here are fixed flags and
 * file paths, which cannot hold a `"` on Windows.
 */
export const spawnPlan = (
  platform: NodeJS.Platform,
  command: string,
  args: readonly string[],
): SpawnPlan =>
  platform === "win32"
    ? { command: [command, ...args].map(quote).join(" "), args: [], shell: true }
    : { command, args, shell: false };

/** The executable a dependency installs in `node_modules/.bin`. */
export const binPath = (platform: NodeJS.Platform, dir: string, name: string): string => {
  const paths = platform === "win32" ? path.win32 : path.posix;
  return paths.join(dir, "node_modules", ".bin", platform === "win32" ? `${name}.cmd` : name);
};
