import { type Canvas, type CanvasNode, vaultFileAt } from "../../core/canvas/index.ts";
import type { VaultFiles } from "../../core/links/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import { unreachable } from "../../lib/result/index.ts";
import { linksToAny } from "./linking-notes.ts";

/** A canvas (白板) whose files to check, and where it is. */
export type CanvasAt = { readonly path: NotePath; readonly canvas: Canvas };

/**
 * The canvases of `canvases` that use any of the files at `targets`, in the
 * order given: on a file card, as a group's image, both found as the canvas
 * finds them (`vaultFileAt`), or by a link or an image in a text card, which
 * are a note's there. A canvas at one of `targets` does not count.
 */
export const canvasesUsing = (
  files: VaultFiles,
  canvases: Iterable<CanvasAt>,
  targets: ReadonlySet<NotePath>,
): NotePath[] => {
  const isTarget = (file: string): boolean => {
    const path = vaultFileAt(files, file);
    return path !== undefined && targets.has(path);
  };
  const uses = (writer: NotePath, node: CanvasNode): boolean => {
    switch (node.kind) {
      case "file":
        return isTarget(node.file);
      case "group":
        return node.background !== undefined && isTarget(node.background.file);
      case "text":
        return linksToAny(files, { path: writer, text: node.text }, targets);
      case "link":
        return false;
      default:
        return unreachable(node);
    }
  };
  return [...canvases].flatMap(({ path, canvas }) =>
    !targets.has(path) && canvas.nodes.some((node) => uses(path, node)) ? [path] : [],
  );
};
