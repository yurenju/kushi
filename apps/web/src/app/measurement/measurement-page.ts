// The measurement page: only the editor, with the app's styles, for
// `pnpm perf:compare` (scripts/perf/compare.ts). That command builds this
// page from the anchor commit and from the working tree, and drives both
// with the same code through `window.kushiMeasurement`.
//
// Keep that interface small and never change its shape: an anchor built
// before the change could not be driven any more. If it must change, the
// same PR moves the anchor (docs/agents/testing.md). Not part of the app:
// vite.measurement.config.ts builds it on its own.
import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import { caret } from "@kushi/core/editor/core/index.ts";
import { vaultFilesAt } from "@kushi/core/editor/core/performance-testing.ts";
import { type EditorView, fixedLinkFiles, mountEditor } from "../../editor/view/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { setInterface } from "../../lib/i18n/index.ts";

export type MeasurementPage = {
  /**
   * Replaces the editor with a focused one for `text`, with `files` (vault
   * paths such as `日記/今天.md`) listed for the link suggestions. Returns
   * the editable element.
   */
  readonly mount: (text: string, files: readonly string[]) => HTMLElement;
  /** Puts the caret at `line`, `column` (0-based) of the mounted editor. */
  readonly placeCaret: (line: number, column: number) => void;
};

declare global {
  interface Window {
    kushiMeasurement: MeasurementPage;
  }
}

// In English, which needs no translations: this page is built without them.
setInterface({ language: "en", texts: {} });

let view: EditorView | undefined;

window.kushiMeasurement = {
  mount: (text, files) => {
    view?.destroy();
    document.body.replaceChildren();
    const host = document.createElement("main");
    host.style.maxWidth = "42rem";
    host.style.margin = "0 auto";
    document.body.append(host);
    view = mountEditor(host, text, {
      linkFiles: fixedLinkFiles(vaultFilesAt(files)),
      foldsSections: true,
    });
    view.focus();
    return view.element;
  },
  placeCaret: (line, column) => {
    (view ?? panic("mount an editor first")).select(caret(line, column));
  },
};
