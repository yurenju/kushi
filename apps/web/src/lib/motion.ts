/**
 * Animations (動態 in docs/design-system.md): how long and in what curve
 * things move, from tokens.css, the same for all that do; and none at all for
 * someone who asked for less motion.
 */
import { panic } from "@kushi/core/lib/result/index.ts";

/** A CSS time, such as `500ms` or `0.5s`, in milliseconds. */
const milliseconds = (time: string): number | undefined => {
  const match = /^(\d*\.?\d+)(m?s)$/.exec(time.trim());
  if (match === null) return undefined;
  const value = Number(match[1]);
  return match[2] === "s" ? value * 1000 : value;
};

/** The time the token `name` says, in milliseconds, as it is for `element`. */
export const durationOf = (name: string, element: Element): number =>
  milliseconds(getComputedStyle(element).getPropertyValue(name)) ??
  panic(`the ${name} token is missing (see tokens.css)`);

/** Whether the person asked for less motion: what would move is then there at once. */
export const wantsLessMotion = (): boolean =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether something comes or goes: what goes is quicker. */
export type Way = "open" | "close";

/**
 * Moves `element` through `keyframes`, which leave out where it is without
 * them, or what `pseudo` names of it. Once over, nothing is left of it.
 */
export const move = (
  element: Element,
  keyframes: Keyframe[],
  way: Way,
  pseudo?: "::before" | "::backdrop",
): Animation =>
  element.animate(keyframes, {
    duration: durationOf(way === "open" ? "--duration-open" : "--duration-close", element),
    easing: getComputedStyle(element).getPropertyValue("--ease-move").trim(),
    ...(pseudo === undefined ? {} : { pseudoElement: pseudo }),
  });
