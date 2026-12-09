// PostToolUse hook (Edit/Write): format the edited file silently, then lint it
// and hand any errors back to the agent.
import path from "node:path";
import { lintFeedback, shouldFormat, shouldLint } from "./decisions.ts";
import { answer, bin, field, readEvent, runCommand, workDir } from "./io.ts";

const event = readEvent();
const dir = workDir(event);
const filePath = field(event["tool_input"], "file_path");

if (typeof filePath === "string") {
  const file = path.resolve(dir, filePath);
  if (shouldFormat(file, dir)) runCommand(dir, bin(dir, "oxfmt"), [file]);
  if (shouldLint(file, dir)) {
    const lint = runCommand(dir, bin(dir, "oxlint"), ["--type-aware", "--format", "agent", file]);
    answer(lintFeedback(path.relative(dir, file), lint));
  }
}
