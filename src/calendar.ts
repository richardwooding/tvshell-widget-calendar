// Parsing iCalendar data and expanding events into concrete occurrences.
//
// ical.js does the heavy lifting: RRULE/RDATE/EXDATE expansion, RECURRENCE-ID
// overrides and VTIMEZONE maths. This module turns its output into plain
// JavaScript Dates in the TV's local time zone.

import ICAL from "ical.js";

type Component = InstanceType<typeof ICAL.Component>;
type Time = InstanceType<typeof ICAL.Time>;
type Event = InstanceType<typeof ICAL.Event>;

export interface Occurrence {
  title: string;
  start: Date;
  /** Exclusive. For all-day events, local midnight after the last day. */
  end: Date;
  allDay: boolean;
  /** Index of the calendar link this came from (for the colour dot). */
  calendar: number;
}

/** Parse ICS text. Throws if it isn't an iCalendar file. */
export function parseCalendar(text: string): Component[] {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("not an iCalendar file");
  const jcal = ICAL.parse(text) as unknown;
  // Several VCALENDARs in one file come back as an array of them.
  const list = Array.isArray(jcal) && Array.isArray(jcal[0]) ? (jcal as unknown[]) : [jcal];
  return list.map((j) => new ICAL.Component(j as never));
}

const MAX_ITERATIONS = 50_000;

/**
 * Every occurrence that overlaps [from, to), across the given calendars.
 * One malformed event is skipped rather than failing the whole calendar.
 */
export function expand(cals: Component[], from: Date, to: Date, calendar = 0): Occurrence[] {
  const out: Occurrence[] = [];
  for (const cal of cals) {
    const masters = new Map<string, Component[]>();
    const exceptions = new Map<string, Component[]>();
    const loose: Component[] = [];
    for (const ve of cal.getAllSubcomponents("vevent")) {
      const uid = String(ve.getFirstPropertyValue("uid") ?? "");
      const target = ve.hasProperty("recurrence-id") ? exceptions : masters;
      if (!uid) {
        loose.push(ve);
        continue;
      }
      const l = target.get(uid);
      if (l) l.push(ve);
      else target.set(uid, [ve]);
    }

    for (const [uid, list] of masters) {
      list.forEach((ve, i) => {
        try {
          const ex = i === 0 ? (exceptions.get(uid) ?? []) : [];
          expandEvent(new ICAL.Event(ve, { exceptions: ex }), from, to, calendar, out);
        } catch {
          // A broken event shouldn't hide the rest of the calendar.
        }
      });
    }
    // Overrides whose master isn't in the file (some servers publish just
    // the changed instance): show them as single events.
    for (const [uid, list] of exceptions) {
      if (masters.has(uid)) continue;
      for (const ve of list) loose.push(ve);
    }
    for (const ve of loose) {
      try {
        const ev = new ICAL.Event(ve, { exceptions: [] });
        if (cancelled(ve)) continue;
        push(out, ev, ev.startDate, ev.endDate, from, to, calendar);
      } catch {
        /* skip */
      }
    }
  }
  return out;
}

function expandEvent(ev: Event, from: Date, to: Date, calendar: number, out: Occurrence[]) {
  if (cancelled(ev.component)) return;
  if (!ev.isRecurring()) {
    push(out, ev, ev.startDate, ev.endDate, from, to, calendar);
    return;
  }
  const seen = new Set<string>();
  const it = ev.iterator();
  for (let n = 0, next = it.next(); next && n < MAX_ITERATIONS; n++, next = it.next()) {
    const details = ev.getOccurrenceDetails(next);
    seen.add(next.toString());
    seen.add(next.convertToZone(ICAL.Timezone.utcTimezone).toString());
    if (!cancelled(details.item.component)) {
      push(out, details.item, details.startDate, details.endDate, from, to, calendar);
    }
    // Stop once the *original* slot is past the window. Overrides moved
    // into the window from later on are picked up below.
    if (toDate(next, tzidOf(ev.component)) >= to) break;
  }
  for (const [id, item] of Object.entries(ev.exceptions)) {
    if (seen.has(id)) continue;
    if (cancelled(item.component)) continue;
    push(out, item, item.startDate, item.endDate, from, to, calendar);
  }
}

function push(out: Occurrence[], ev: Event, s: Time, e: Time, from: Date, to: Date, calendar: number) {
  if (!s) return;
  const comp = ev.component;
  const start = toDate(s, tzidOf(comp, "dtstart"));
  let end = e ? toDate(e, tzidOf(comp, comp.hasProperty("dtend") ? "dtend" : "dtstart")) : start;
  if (end < start) end = start;
  const allDay = s.isDate;
  if (allDay && end.getTime() === start.getTime()) end = addDays(start, 1);
  // Zero-length events still count as "at" their start time.
  const effectiveEnd = end > start ? end : new Date(start.getTime() + 1);
  if (start >= to || effectiveEnd <= from) return;
  out.push({ title: titleOf(comp), start, end, allDay, calendar });
}

function cancelled(c: Component): boolean {
  return String(c.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";
}

function titleOf(c: Component): string {
  const s = c.getFirstPropertyValue("summary");
  const t = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
  return t || "(No title)";
}

function tzidOf(c: Component, prop = "dtstart"): string | undefined {
  const p = c.getFirstProperty(prop);
  const tz = p?.getParameter("tzid");
  return typeof tz === "string" ? tz : undefined;
}

/**
 * An ICAL.Time as a JavaScript Date (an instant), read in the TV's zone:
 *   - DATE values are local midnight;
 *   - UTC times convert exactly;
 *   - a TZID the browser knows (IANA names such as Europe/London) uses the
 *     browser's zone database. Published VTIMEZONEs are often truncated or
 *     stale, and Chromium's data is kept current;
 *   - any other TZID (Outlook's "South Africa Standard Time", custom
 *     zones) uses the file's VTIMEZONE via ical.js;
 *   - floating times, and TZIDs nobody can resolve, are local wall-clock
 *     time.
 */
export function toDate(t: Time, tzid?: string): Date {
  if (t.isDate) return new Date(t.year, t.month - 1, t.day);
  const zone = t.zone;
  if (zone?.tzid === "UTC") return t.toJSDate();
  const name = tzid ?? (zone && zone.tzid !== "floating" ? zone.tzid : undefined);
  if (name && knownZone(name)) return wallTimeIn(name, t.year, t.month, t.day, t.hour, t.minute, t.second);
  const floating = !zone || zone === ICAL.Timezone.localTimezone || zone.tzid === "floating";
  if (floating) return new Date(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  return t.toJSDate();
}

const zoneOK = new Map<string, boolean>();
function knownZone(tz: string): boolean {
  let ok = zoneOK.get(tz);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      ok = true;
    } catch {
      ok = false;
    }
    zoneOK.set(tz, ok);
  }
  return ok;
}

/** The instant when the wall clock in zone tz reads the given time. */
export function wallTimeIn(tz: string, y: number, mo: number, d: number, h: number, mi: number, s: number): Date {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  // Two rounds converge for every real-world zone, including at DST edges.
  let guess = wall - offsetMs(tz, wall);
  guess = wall - offsetMs(tz, guess);
  return new Date(guess);
}

const fmts = new Map<string, Intl.DateTimeFormat>();
function offsetMs(tz: string, at: number): number {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    fmts.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(at))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return asUTC - Math.floor(at / 1000) * 1000;
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
