## Project overview

Start with `docs/overview.md` (goal, principles, roadmap, M1 scope), then `GLOSSARY.md` and `docs/adr/`.

## Language

- Talk to the user in Traditional Chinese: replies, explanations, questions, summaries, and the recap in the next-step box. This holds even when the request, a skill, an issue, or a tool's output is in English. Keep identifiers, commands, and file names as they are.

- Docs (`docs/`, `GLOSSARY.md`, ADRs) are written in Traditional Chinese; give the English term the first time a domain term appears.
- Code, comments, and commit messages are in English.
- The app's interface text is written in English in the code, and every PR brings its translation into all supported languages. Read a language's guide (`packages/core/src/translations/<language>/guide.md`) before you translate into it. See `docs/agents/coding-standards.md` (介面文字).
- PR titles and descriptions are in Traditional Chinese; keep identifiers, commands, and file names as they are.

## Checks

`pnpm check` is the one check command: type check, format check, lint, all tests (Node and browser). Its error messages say how to fix each problem; follow them.

Run the full `pnpm check` once per PR, before the first push; CI runs it on every push after that, plus Firefox, in about four minutes. If that one run fails, fix it and rerun only the tests that failed. For every later push (the next ticket, review fixes, a merge of `main`), run `pnpm check:fast` and the browser tests your change affects (`pnpm exec vitest run --project browser <files>`), push, and go on working while CI runs. The PR is done only when CI is green on its latest commit: read the result yourself, and fix a red run before you push anything else. A PR that conflicts with `main` gets no CI run, so resolve conflicts first (in a stack, rebase it; never merge `main` into it).

`pnpm check` runs Chromium only, so before every push, the first one included, also run the browser test files you added or changed in Firefox: `KUSHI_TEST_BROWSER=firefox pnpm exec vitest run --project browser <files>`. After merging `main`, that includes tests it brought in for code you changed. The whole suite in Firefox stays with CI.

`pnpm check:fast` is the same minus the browser tests, and minus the server's tests unless the branch changes something they load (`apps/server`, `packages/core`, shared config; see `scripts/server-tests.ts`). Without the server's tests it is meant to stay within about fifteen seconds. Run it yourself when you finish a change, before you report it done or commit. Fix what your change broke; if you cannot make it pass, say plainly in your report which step fails and why. If a failure is not caused by your change, do not fix it; mention it in your report. When it is a test in a full `pnpm check` that looks unrelated, spend no more than a couple of minutes on it: run `pnpm flaky:observe --note "<why it looks unrelated, any clue you saw>" "<part of the test name>"` before running the tests again, link the issue it prints in your report (a test with no `flaky` issue is not recorded: give its name and error in your report instead, and open no issue), and go back to your work.

First-time setup: `pnpm install`, then `pnpm exec playwright install chromium firefox` for the browser tests. In a cloud session, first `export PLAYWRIGHT_BROWSERS_PATH=/tmp/pw` and keep it set for every test command: the preinstalled Chromium is not the version the repo pins, and there is no Firefox. If `pnpm` is not on PATH, run `corepack enable pnpm` (it installs the version `packageManager` pins); when Node's own folder is not on PATH (fnm on Windows), add `--install-directory` with a folder that is. On Windows on ARM the browser tests run in the installed Edge, because Playwright's Chromium for Windows is x64 only (see `vitest.config.ts`).

`pnpm check` and `pnpm check:fast` stop before the tests when the type check, format check, or lint fails (CI runs everything), so fix those and run the check again.

`pnpm check:static` runs only those steps, no tests, in about ten seconds. Run it after each round of edits. After an Edit/Write, a PostToolUse hook also formats the file with oxfmt and lints it (fix what it reports right away), but nothing does that for files you change through the shell, and cloud sessions that start outside the repo's folder do not load the hook at all. `pnpm format` formats the whole repo.

## Working rules

- Features and bug fixes start with a failing test (TDD). Watch new browser tests fail with `KUSHI_EXPECT_RED=1`: a missing element then fails after 1 second instead of 15. Never set it for any other run. See `docs/agents/testing.md`.
- Failures are either expected errors, carried in the return type, or defects, raised with `panic`.
- The repo is a pnpm workspace: `packages/core` (`@kushi/core`: `lib`, `core`, `editor/core`, `sync`; no DOM), `apps/web` (the app: `lib`, `editor/view`, `adapters`, `app`, static files, Vite config), `apps/server`. A package imports only what its `package.json` lists; the server never depends on React or `editor/view`. See `docs/agents/coding-standards.md` (套件).
- Each package's `src/` is layered and imports only point down: `lib` → `core` → `editor/core` → `sync` → `editor/view` → `adapters` → `app`.
- Before you implement an issue or a spec (the `build-ticket` and `build-spec` skills, or a plain request), claim it: assign it to yourself before you explore or write anything, and stop if someone else already has it. Another agent picks up issues on its own. See `docs/agents/issue-tracker.md` (Claiming an issue before implementing it).
- A standalone issue is one branch and one PR; a spec is one PR, or a stack of them when it is large (next bullet). Keep PRs small; when one grows, say why in its description. The owner merges PRs.
- A feature bigger than one small PR becomes a spec: one issue for the whole feature, its pieces as sub-issue tickets. Up to about 4,000 added lines (tests included), the tickets land on one integration branch, and that branch is the spec's one PR. Above that, each ticket is a PR of its own, stacked on the one below, and each must be worth merging alone. The spec says which (交付方式); see `docs/agents/build-spec.md`. The owner settles the scope with the `clarify-scope` skill, then `write-issue` writes them; when a discussion ends in such a feature, propose a spec instead of a single issue.

## Which doc to read when

- Before writing or changing code → `docs/agents/coding-standards.md`
- Adding or changing text the interface shows → `docs/agents/coding-standards.md` (介面文字) and the guide of each language
- A function can fail, or you wrap an external API → `docs/agents/errors.md`
- Writing tests → `docs/agents/testing.md`
- A test fails only sometimes, or only in CI → `docs/agents/testing.md` (測試偶爾失敗): CI retries and records it on a `flaky` issue; one you meet locally while working on something else goes there with `pnpm flaky:observe`, without digging; when fixing it is your task, first look for other `flaky` issues with the same cause, then 15 minutes to reproduce it, then add diagnostics; after two rounds pointing at the test environment, test it another way
- Before handing a human something to check (how it looks or behaves) → screenshot and drive it yourself first, see `docs/agents/testing.md` (交給人之前先自己驗證)
- Opening a PR that changes how the UI looks → attach screenshots with `gh pr create --attach`, see `docs/agents/testing.md` (PR 附截圖)
- Building UI or writing styles (colours, fonts, spacing, layout) → `docs/design-system.md`
- Adding or changing a keyboard shortcut → `docs/keyboard-shortcuts.md`
- Touching the editor's input handling, or fixing a Chinese IME bug → `docs/agents/editor-input.md`
- Changing the sync protocol (ServerVault ops, events) → `docs/agents/sync-protocol.md`
- The user reports a problem in the deployed app (failed or slow sync, a broken screen) or pastes a problem number, or you add a diagnostic event → `docs/agents/diagnostics.md` (`pnpm diagnostics` looks it up)
- Implementing a whole spec (the `build-spec` skill) → `docs/agents/build-spec.md`
- Before writing HTML, CSS, or using browser APIs → consult the `modern-web-guidance` skill

## Agent skills

The development workflow uses these skills, from the owner's claude.ai account:

- `clarify-scope`: settle the goal and scope in rounds of questions, before an issue is written or from a `needs-triage` one.
- `write-issue`: record a problem as `needs-triage` without asking questions, or write what was settled as one `ready-for-agent` issue, or a spec with tickets.
- `find-cause`: find why something is broken, flaky, or slow, before fixing it; works without an issue. The fix goes through `build-ticket`.
- `build-ticket`: implement one issue, as one PR.
- `build-spec`: implement a whole spec, as one PR, or as stacked PRs when it is large.

### Issue tracker

Issues are tracked in GitHub Issues (yurenju/kushi) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
