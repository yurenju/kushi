/** Whether `text` is a date and time in ISO 8601 with its time zone, so it means the same moment everywhere. */
export const isMoment = (text: string): boolean =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(text) &&
  !Number.isNaN(Date.parse(text));

/** The last moment ISO 8601 writes with a year of four digits, as `isMoment` takes it. */
export const LAST_MOMENT = Date.parse("9999-12-31T23:59:59.999Z");
