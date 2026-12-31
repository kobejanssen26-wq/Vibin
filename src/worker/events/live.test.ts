import { describe, expect, it } from "vitest";
import { buildSessions, dailySessions, upcomingSessions } from "./sessions";
import { mapUitEvent } from "./sources/uitdatabank";
import { mapTmEvent } from "./sources/ticketmaster";
import { wallClockToEpoch } from "../lib/dates";

const now = wallClockToEpoch(2027, 1, 4, 12, 0); // a Monday

describe("live event moments", () => {
  it("drops what is over and keeps one block per moment", () => {
    expect(buildSessions([{ start: now - 7200, end: now - 3600 }, { start: now + 3600, end: null }], now)).toEqual([[now + 3600, now + 5 * 3600]]);
  });
  it("follows the weekly opening hours of a pop-up", () => {
    const s = dailySessions(wallClockToEpoch(2027, 1, 1, 0, 0), wallClockToEpoch(2027, 1, 17, 23, 59), now, [
      { dayOfWeek: ["saturday", "sunday"], opens: "11:00", closes: "18:00" },
    ]);
    expect(s.map(([a]) => a)).toEqual([9, 10, 16, 17].map((d) => wallClockToEpoch(2027, 1, d, 11, 0)));
  });
  it("skips what runs all year", () => {
    expect(dailySessions(now, now + 300 * 86400, now)).toEqual([]);
  });
  it("forgets ended moments of a stored event", () => {
    expect(upcomingSessions(JSON.stringify([[now - 100, now - 50], [now + 100, now + 200]]), now)).toEqual([[now + 100, now + 200]]);
  });
});

describe("feeds", () => {
  it("reads a UiTdatabank event", () => {
    const e = mapUitEvent(
      {
        "@id": "https://io.uitdatabank.be/event/abc",
        name: { nl: "Pop-up tent met workshop" },
        calendarType: "single",
        startDate: "2027-01-09T14:00:00+01:00",
        endDate: "2027-01-09T17:00:00+01:00",
        location: { name: { nl: "Grote Markt" }, address: { nl: { addressLocality: "Hoogstraten" } }, geo: { latitude: 51.4, longitude: 4.76 } },
        terms: [{ domain: "eventtype", label: "Evenement" }],
        priceInfo: [{ category: "base", price: 0 }],
        image: "https://images.uitdatabank.be/x.jpg",
      },
      now,
    )!;
    expect(e).toMatchObject({ externalId: "abc", priceType: "free", city: "Hoogstraten", sessions: [[wallClockToEpoch(2027, 1, 9, 14, 0), wallClockToEpoch(2027, 1, 9, 17, 0)]] });
    expect(mapUitEvent({ "@id": "a/b", name: "x", calendarType: "permanent" }, now)).toBeNull();
  });
  it("reads a Ticketmaster show and marks a cancelled one", () => {
    const e = mapTmEvent({ id: "1", name: "Show", dates: { start: { dateTime: "2027-02-01T19:00:00Z" }, status: { code: "canceled" } } }, now)!;
    expect(e.status).toBe("cancelled");
    expect(e.sessions).toHaveLength(1);
  });
});
