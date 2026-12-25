/** An editor on screen as dev builds have it: checked after each input, and given to agents. */
import type { EditorOptions, EditorView } from "../../editor/view/index.ts";

type DevEditorModule = typeof import("../dev-editor.ts");

/**
 * The tools dev builds give agents and developers (dev-editor.ts), loaded
 * on the side; production builds neither load nor bundle them, which
 * `scripts/verify-dist.ts` checks.
 */
const devEditorModule: Promise<DevEditorModule> | undefined = import.meta.env.DEV
  ? import("../dev-editor.ts")
  : undefined;
/** The dev tools once loaded: an input handled before then goes unchecked. */
let devEditor: DevEditorModule | undefined;
void devEditorModule?.then((loaded) => {
  devEditor = loaded;
});

/** Dev builds check the editor's screen against its model after each input and log what disagrees. */
export const devEditorOptions: Pick<EditorOptions, "checkAfterInput"> = import.meta.env.DEV
  ? { checkAfterInput: (view, lines) => devEditor?.checkAfterInput(view, lines) }
  : {};

/**
 * Gives agents `view` as `kushiDevEditor` in dev builds, once the dev tools
 * are loaded; returns a function that takes it back, in that order.
 */
export const showInDev = (view: EditorView): (() => void) => {
  if (devEditorModule === undefined) return () => undefined;
  const shown = devEditorModule.then((loaded) => loaded.showToAgents(view));
  return () => void shown.then((hide) => hide());
};
