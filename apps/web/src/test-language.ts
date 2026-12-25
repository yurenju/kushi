// Runs in every file of the `browser` and `perf` projects (`setupFiles` in
// scripts/test-projects.ts): each test starts with the interface in
// Traditional Chinese, whatever the browser prefers and whatever the test
// before it chose. A test in another language calls `showIn` first.
import { beforeEach } from "vitest";
import { showIn } from "./lib/i18n/testing.ts";

beforeEach(() => showIn("zh-Hant"));
