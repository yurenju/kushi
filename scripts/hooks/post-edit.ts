// PostToolUse hook (Edit/Write): format the edited file silently, then lint it
// and hand any errors back to the agent.
import path from "node:path";
import { lintFeedback, shouldFormat, shouldLint } from "./decisions.ts";
import { answer, bin, field, projectDir, readEvent, runCommand } from "./io.ts";

const filePath = field(readEvent()["tool_input"], "file_path");

if (typeof filePath === "string") {
  const file = path.resolve(projectDir, filePath);
  if (shouldFormat(file, projectDir)) runCommand(bin("oxfmt"), [file]);
  if (shouldLint(file, projectDir)) {
    const lint = runCommand(bin("oxlint"), ["--type-aware", "--format", "agent", file]);
    answer(lintFeedback(path.relative(projectDir, file), lint));
  }
}
