// Turning occurrences into the day-by-day agenda the widget shows.

import { addDays, startOfDay, type Occurrence } from "./calendar";

export type Span =
  | "allday" // an all-day event, or a timed one covering this whole day
  | "timed" // starts and ends on this day
  | "starts" // starts this day, ends on a later one
  | "ends"; // started earlier, ends this day

export interface AgendaItem {
  title: string;
  calendar: number;
  span: Span;
  start: Date;
  end: Date;
}

export interface AgendaDay {
  date: Date;
  label: string;
  items: AgendaItem[];
}

/**
 * Group occurrences into days from today for `days` days. Events that have
 * ended by `now` are hidden; multi-day events appear on every day they
 * cover. Days without events are left out.
 */
export function buildAgenda(occ: Occurrence[], now: Date, days: number, locale?: string): AgendaDay[] {
  const today = startOfDay(now);
  const out: AgendaDay[] = [];
  const live = occ.filter((o) => effectiveEnd(o) > now);
  for (let i = 0; i < days; i++) {
    const dayStart = addDays(today, i);
    const dayEnd = addDays(today, i + 1);
    const items: AgendaItem[] = [];
    for (const o of live) {
      const end = effectiveEnd(o);
      if (o.start >= dayEnd || end <= dayStart) continue;
      items.push({ title: o.title, calendar: o.calendar, span: spanOn(o, dayStart, dayEnd), start: o.start, end: o.end });
    }
    if (!items.length) continue;
    items.sort(byTime);
    out.push({ date: dayStart, label: dayLabel(dayStart, today, locale), items });
  }
  return out;
}

function effectiveEnd(o: Occurrence): Date {
  return o.end > o.start ? o.end : new Date(o.start.getTime() + 1);
}

function spanOn(o: Occurrence, dayStart: Date, dayEnd: Date): Span {
  if (o.allDay) return "allday";
  const startsHere = o.start >= dayStart;
  const endsHere = o.end <= dayEnd;
  if (startsHere && endsHere) return "timed";
  if (startsHere) return "starts";
  if (endsHere && o.end > dayStart) return "ends";
  return "allday";
}

const RANK: Record<Span, number> = { allday: 0, ends: 1, timed: 2, starts: 2 };

function byTime(a: AgendaItem, b: AgendaItem): number {
  return (
    RANK[a.span] - RANK[b.span] ||
    (a.span === "ends" ? a.end.getTime() - b.end.getTime() : 0) ||
    (a.span === "allday" ? 0 : a.start.getTime() - b.start.getTime()) ||
    a.title.localeCompare(b.title) ||
    a.calendar - b.calendar
  );
}

export function dayLabel(day: Date, today: Date, locale?: string): string {
  const diff = Math.round((startOfDay(day).getTime() - today.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return day.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
}

/** "09:00–10:30", "9–10:30am", "All day", "18:00 →", "→ 02:00". */
export function timeLabel(item: AgendaItem, h24: boolean): string {
  switch (item.span) {
    case "allday":
      return "All day";
    case "starts":
      return `${clock(item.start, h24)} →`;
    case "ends":
      return `→ ${clock(item.end, h24)}`;
    case "timed":
      if (item.end.getTime() <= item.start.getTime()) return clock(item.start, h24);
      return range(item.start, item.end, h24);
  }
}

/** timeLabel for a narrow card: start times only ("09:00", "9:30am"). */
export function shortTimeLabel(item: AgendaItem, h24: boolean): string {
  return item.span === "timed" ? clock(item.start, h24) : timeLabel(item, h24);
}

function range(a: Date, b: Date, h24: boolean): string {
  if (h24) return `${clock(a, true)}–${clock(b, true)}`;
  const sameHalf = a.getHours() < 12 === b.getHours() < 12;
  return sameHalf ? `${clock(a, false, false)}–${clock(b, false)}` : `${clock(a, false)}–${clock(b, false)}`;
}

export function clock(d: Date, h24: boolean, suffix = true): string {
  const h = d.getHours();
  const m = d.getMinutes();
  if (h24) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  const h12 = h % 12 || 12;
  const mm = m ? `:${String(m).padStart(2, "0")}` : "";
  return `${h12}${mm}${suffix ? (h < 12 ? "am" : "pm") : ""}`;
}
