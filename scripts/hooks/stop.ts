// Stop hook: run `pnpm check:fast` before the agent ends its turn, but only
// when the working tree changed (see `stopDecision`).
import { stopDecision } from "./decisions.ts";
import {
  answer,
  readEvent,
  readState,
  runFastCheck,
  sessionId,
  treeHash,
  workDir,
  writeState,
} from "./io.ts";

const event = readEvent();
const dir = workDir(event);
const session = sessionId(event);
const tree = treeHash(dir);

// Outside a git checkout there is no tree to compare, so there is nothing to do.
if (tree !== undefined) {
  const { output, state } = stopDecision({
    state: readState(dir, session),
    tree,
    stopHookActive: event["stop_hook_active"] === true,
    runCheck: () => runFastCheck(dir),
  });
  writeState(dir, session, state);
  answer(output);
}
