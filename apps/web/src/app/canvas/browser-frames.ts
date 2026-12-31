import type { Frames } from "@kushi/core/workflows/canvas/canvas-store.ts";
import { wantsLessMotion } from "../../lib/motion.ts";

/** An animation is not played for someone who asked for less motion, nor on a page not in sight, which draws no frames. */
export const browserFrames: Frames = {
  animates: () => !wantsLessMotion() && document.visibilityState === "visible",
  request: (draw) => requestAnimationFrame(draw),
  cancel: (frame) => cancelAnimationFrame(frame),
};
