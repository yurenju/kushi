import { describe, expect, it } from "vitest";
import { type EventsBody, parseEventsBody } from "./events-http.ts";

const on: EventsBody = {
  state: "on",
  calendars: [{ id: "me@example.com", name: "我", color: "#039be5" }],
  events: [
    {
      id: "a",
      calendar: "me@example.com",
      title: "晚餐",
      when: { _tag: "Times", start: 1, end: 2 },
      location: "車站",
      description: "帶傘",
      link: "https://www.google.com/calendar/event?eid=a",
    },
    {
      id: "b",
      calendar: "me@example.com",
      busy: true,
      when: { _tag: "Days", first: "2027-01-01", last: "2027-01-02" },
    },
  ],
  unread: ["other"],
};

describe("parseEventsBody", () => {
  it.each<EventsBody>([on, { state: "off" }, { state: "reconnect" }])(
    "reads what a server sends",
    (body) => {
      expect(parseEventsBody(JSON.parse(JSON.stringify(body)))).toEqual(body);
    },
  );

  it("is nothing for an answer that is none, or a state from a newer server", () => {
    for (const raw of [undefined, "on", {}, { state: "paused" }, []]) {
      expect(parseEventsBody(raw)).toBeUndefined();
    }
  });

  it("leaves out what makes no sense, and keeps the rest", () => {
    const [event] = on.events;
    expect(
      parseEventsBody({
        ...on,
        events: [{ ...event, when: { _tag: "Days", first: "soon", last: "later" } }, {}, event],
      }),
    ).toEqual({ ...on, events: [event] });
  });

  it("lets through no link but Google's, and no colour that is none", () => {
    for (const link of [
      "javascript:alert(1)",
      "http://www.google.com/calendar",
      "https://www.google.com.evil.example/",
    ]) {
      const body = parseEventsBody({ ...on, events: [{ ...on.events[0], link }] });
      expect(body).toMatchObject({ events: [{ id: "a" }] });
      expect(JSON.stringify(body)).not.toContain(link);
    }
    expect(
      parseEventsBody({ ...on, calendars: [{ id: "x", color: "red;background:url(x)" }] }),
    ).toMatchObject({ calendars: [{ id: "x", name: "x", color: "#8b8986" }] });
  });
});
