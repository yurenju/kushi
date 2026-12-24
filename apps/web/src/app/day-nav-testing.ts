// Going from day to day above a daily note, for the tests of both layouts.
import { page } from "vitest/browser";
import { textsOf } from "./testing.tsx";

export const nav = () => page.getByRole("navigation", { name: "換日期" });
export const before = () => nav().getByRole("link", { name: "前一天" });
export const after = () => nav().getByRole("link", { name: "後一天" });
export const today = () => nav().getByRole("link", { name: "今天" });
export const calendarButton = () => nav().getByRole("button", { name: "選日期" });
export const calendar = () => page.getByRole("dialog", { name: "選日期" });
/** The day in the calendar whose full date `name` begins with, as it is read out. */
export const dayIn = (name: string) =>
  calendar().getByRole("button", { name: new RegExp(`^${name}`) });
export const month = () => textsOf(".calendar-month").join("");
/** The day an open calendar has the focus on; undefined while it is elsewhere. */
export const dayWithFocus = () =>
  document.activeElement?.closest<HTMLElement>(".calendar-day")?.dataset["day"];
/** The days of the open calendar that `which` selects, in order. */
export const daysThat = (which: string) =>
  Array.from(
    document.querySelectorAll<HTMLElement>(`.calendar-day${which}`),
    ({ dataset }) => dataset["day"],
  );
