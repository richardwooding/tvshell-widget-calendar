import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAgenda, clock, shortTimeLabel, timeLabel } from "../src/agenda";
import { addDays, expand, parseCalendar, startOfDay, wallTimeIn, type Occurrence } from "../src/calendar";
import { normaliseLink, parseLinks } from "../src/links";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

// Wednesday 30 December 2026, 08:00 in Johannesburg (UTC+2).
const NOW = new Date("2026-12-30T06:00:00Z");

function window(now = NOW, days = 7) {
  const from = startOfDay(now);
  return { from, to: addDays(from, days) };
}

function hhmm(d: Date) {
  return clock(d, true);
}

describe("time zone under test", () => {
  it("is Africa/Johannesburg", () => {
    expect(NOW.getHours()).toBe(8);
    expect(NOW.getTimezoneOffset()).toBe(-120);
  });
});

describe("links", () => {
  it("splits lines, drops blanks and turns webcal into https", () => {
    expect(
      parseLinks(" https://calendar.google.com/calendar/ical/a/private-x/basic.ics \n\nwebcal://p01-caldav.icloud.com/published/2/abc\r\n"),
    ).toEqual([
      "https://calendar.google.com/calendar/ical/a/private-x/basic.ics",
      "https://p01-caldav.icloud.com/published/2/abc",
    ]);
    expect(parseLinks(undefined)).toEqual([]);
    expect(normaliseLink("WEBCAL://x.example.com/a.ics")).toBe("https://x.example.com/a.ics");
  });
});

describe("Google-style calendar", () => {
  const cals = parseCalendar(fixture("google.ics"));
  const { from, to } = window();
  const occ = expand(cals, from, to, 0);
  const byTitle = (t: string) => occ.filter((o) => o.title === t);

  it("expands the weekly RRULE, skipping the EXDATE and the moved slot", () => {
    const standups = byTitle("Team standup").map((o) => o.start.toISOString());
    // Wed 30 Dec is EXDATEd; Fri 1 Jan stays; Mon 4 Jan was moved.
    expect(standups).toEqual(["2027-01-01T07:00:00.000Z"]);
  });

  it("applies RECURRENCE-ID overrides, including one moved in from past the window", () => {
    const moved = byTitle("Team standup (moved)");
    expect(moved).toHaveLength(1);
    expect(hhmm(moved[0].start)).toBe("14:00");
    expect(moved[0].start.getDate()).toBe(5);
    const pulled = byTitle("Team standup (pulled forward)");
    expect(pulled).toHaveLength(1);
    expect(hhmm(pulled[0].start)).toBe("16:00");
  });

  it("reads DATE values as local all-day events with an exclusive end", () => {
    const [h] = byTitle("Family holiday");
    expect(h.allDay).toBe(true);
    expect(h.start).toEqual(new Date(2026, 11, 31));
    expect(h.end).toEqual(new Date(2027, 0, 3));
  });

  it("converts a TZID in another zone to local time", () => {
    const [c] = byTitle("Call with the London office");
    expect(c.start.toISOString()).toBe("2026-12-31T15:00:00.000Z");
    expect(hhmm(c.start)).toBe("17:00");
    expect(hhmm(c.end)).toBe("18:00");
  });

  it("converts UTC times", () => {
    const [d] = byTitle("Release deploy");
    expect(hhmm(d.start)).toBe("14:00");
  });

  it("drops cancelled events and events outside the window", () => {
    expect(byTitle("Cancelled brunch")).toEqual([]);
    expect(byTitle("Outside the window")).toEqual([]);
  });

  it("builds the agenda by day, hiding events that have ended", () => {
    const days = buildAgenda(occ, NOW, 7, "en-GB");
    const view = days.map((d) => [d.label, d.items.map((i) => `${timeLabel(i, true)} ${i.title}`)]);
    expect(view).toEqual([
      ["Today", ["14:00–15:00 Release deploy"]],
      [
        "Tomorrow",
        ["All day Family holiday", "17:00–18:00 Call with the London office", "20:00 → New Year's Eve party"],
      ],
      [
        "Friday 1 January",
        ["All day Family holiday", "→ 01:00 New Year's Eve party", "09:00–09:30 Team standup"],
      ],
      ["Saturday 2 January", ["All day Family holiday"]],
      ["Tuesday 5 January", ["14:00–14:30 Team standup (moved)", "16:00–16:30 Team standup (pulled forward)"]],
    ]);
  });

  it("hides an event once it ends, and keeps one in progress", () => {
    const at = new Date("2026-12-30T12:30:00Z"); // 14:30 local, mid-deploy
    expect(buildAgenda(occ, at, 1)[0].items.map((i) => i.title)).toEqual(["Release deploy"]);
    const after = new Date("2026-12-30T13:00:00Z");
    expect(buildAgenda(occ, after, 1)).toEqual([]);
  });

  it("uses 12-hour labels when asked", () => {
    const days = buildAgenda(occ, NOW, 2, "en-GB");
    expect(timeLabel(days[0].items[0], false)).toBe("2–3pm");
    expect(timeLabel(days[1].items[1], false)).toBe("5–6pm");
    expect(timeLabel(days[1].items[2], false)).toBe("8pm →");
  });

  it("shows start times only on a narrow card", () => {
    const days = buildAgenda(occ, NOW, 2, "en-GB");
    expect(shortTimeLabel(days[0].items[0], false)).toBe("2pm");
    expect(shortTimeLabel(days[0].items[0], true)).toBe("14:00");
    expect(shortTimeLabel(days[1].items[2], false)).toBe("8pm →");
  });
});

describe("iCloud-style calendar", () => {
  const cals = parseCalendar(fixture("icloud.ics"));
  const { from, to } = window();
  const occ = expand(cals, from, to, 1);

  it("unfolds lines and unescapes text", () => {
    expect(occ.some((o) => o.title === "Drop the car at the garage for its service and pick up the courtesy car before work")).toBe(true);
    expect(occ.some((o) => o.title === "Book club at Thandi's, bring the wine")).toBe(true);
  });

  it("stops a COUNT rule after its last occurrence", () => {
    const gym = occ.filter((o) => o.title === "Gym").map((o) => o.start.getDate());
    expect(occ.filter((o) => o.title === "Gym").map((o) => hhmm(o.start))).toEqual(["17:30", "17:30"]);
    // 29, 30, 31 Dec; the 29th is before the window.
    expect(gym).toEqual([30, 31]);
  });

  it("reads floating times as local wall-clock time", () => {
    const [b] = occ.filter((o) => o.title.startsWith("Book club"));
    expect(hhmm(b.start)).toBe("19:00");
    expect(b.start.getDate()).toBe(3);
  });

  it("gives a DATE event without DTEND one day, on every weekly repeat", () => {
    const bins = occ.filter((o) => o.title === "Bin day");
    expect(bins.map((b) => [b.start.getDate(), b.allDay, b.end.getDate()])).toEqual([[5, true, 6]]);
  });

  it("keeps a calendar index for the colour dot", () => {
    expect(new Set(occ.map((o) => o.calendar))).toEqual(new Set([1]));
  });
});

describe("Outlook-style calendar", () => {
  const cals = parseCalendar(fixture("outlook.ics"));
  const { from, to } = window();
  const occ = expand(cals, from, to, 2);

  it("uses the file's VTIMEZONE for a Windows zone name", () => {
    const [q] = occ.filter((o) => o.title === "Quarterly review");
    // 15:00 in Berlin/Amsterdam in winter (UTC+1) is 16:00 in Johannesburg.
    expect(hhmm(q.start)).toBe("16:00");
    expect(hhmm(q.end)).toBe("17:30");
  });

  it("drops an occurrence cancelled with RECURRENCE-ID", () => {
    expect(occ.filter((o) => o.title === "Planning")).toEqual([]);
    const next = expand(cals, from, addDays(to, 7), 2).filter((o) => o.title === "Planning");
    expect(next.map((o) => [o.start.getDate(), hhmm(o.start)])).toEqual([[7, "11:00"]]);
  });
});

describe("robustness", () => {
  it("trusts the browser's zone data over a wrong VTIMEZONE for an IANA name", () => {
    const ics = fixture("icloud.ics").replace("TZOFFSETTO:+0200\r\nEND:STANDARD", "TZOFFSETTO:+0300\r\nEND:STANDARD");
    expect(ics).not.toBe(fixture("icloud.ics"));
    const { from, to } = window();
    const [d] = expand(parseCalendar(ics), from, to).filter((o) => o.title === "Dentist");
    expect(hhmm(d.start)).toBe("10:00");
  });

  it("rejects text that isn't a calendar", () => {
    expect(() => parseCalendar("<html>Sign in</html>")).toThrow();
  });

  it("uses the browser's zone data for a TZID without a VTIMEZONE", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:ny",
      "DTSTART;TZID=America/New_York:20261231T090000",
      "DTEND;TZID=America/New_York:20261231T100000",
      "SUMMARY:New York sync",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:broken",
      "DTSTART:not-a-date",
      "SUMMARY:Broken",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const { from, to } = window();
    const occ = expand(parseCalendar(ics), from, to);
    expect(occ.map((o) => [o.title, o.start.toISOString()])).toEqual([["New York sync", "2026-12-31T14:00:00.000Z"]]);
  });

  it("finds the right instant across a DST change", () => {
    // 01:30 on 29 March 2026 doesn't exist in London; 02:30 BST is 01:30 UTC.
    expect(wallTimeIn("Europe/London", 2026, 3, 29, 2, 30, 0).toISOString()).toBe("2026-03-29T01:30:00.000Z");
    expect(wallTimeIn("Europe/London", 2026, 7, 1, 12, 0, 0).toISOString()).toBe("2026-07-01T11:00:00.000Z");
  });

  it("puts a timed event that covers a whole day under All day", () => {
    const o: Occurrence = {
      title: "Conference",
      start: new Date(2026, 11, 30, 9),
      end: new Date(2027, 0, 1, 17),
      allDay: false,
      calendar: 0,
    };
    const days = buildAgenda([o], NOW, 3);
    expect(days.map((d) => timeLabel(d.items[0], true))).toEqual(["09:00 →", "All day", "→ 17:00"]);
  });
});

describe("another TV time zone", () => {
  it("shows the same events in New York local time", () => {
    const prev = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const now = new Date("2026-12-30T13:00:00Z"); // 08:00 in New York
      expect(now.getHours()).toBe(8);
      const { from, to } = window(now, 3);
      const occ = expand(parseCalendar(fixture("google.ics")), from, to);
      const [c] = occ.filter((o) => o.title === "Call with the London office");
      expect(hhmm(c.start)).toBe("10:00");
      const [h] = occ.filter((o) => o.title === "Family holiday");
      expect(h.start).toEqual(new Date(2026, 11, 31)); // all-day stays on its date
    } finally {
      process.env.TZ = prev;
    }
  });
});
