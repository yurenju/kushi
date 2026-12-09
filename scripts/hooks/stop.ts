// Stop hook: run `pnpm check` before the agent ends its turn.
import { stopDecision } from "./decisions.ts";
import { answer, readEvent, runCommand } from "./io.ts";

const stopHookActive = readEvent()["stop_hook_active"] === true;
answer(stopDecision(runCommand(process.execPath, ["scripts/check.ts"]), stopHookActive));
