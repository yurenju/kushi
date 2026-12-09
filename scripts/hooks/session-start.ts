// SessionStart hook: record the tree the session starts from and whether
// `pnpm check:fast` passes there, so the Stop hook can tell the agent's
// breakage from breakage that was already there.
import { sessionStartDecision } from "./decisions.ts";
import { answer, readEvent, runFastCheck, sessionId, treeHash, workDir, writeState } from "./io.ts";

const event = readEvent();
const dir = workDir(event);
const tree = treeHash(dir);

if (tree !== undefined) {
  const { output, state } = sessionStartDecision(tree, runFastCheck(dir));
  writeState(dir, sessionId(event), state);
  answer(output);
}
