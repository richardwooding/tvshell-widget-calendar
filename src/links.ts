// Calendar links come from a textarea, one per line. They usually carry a
// secret token, so this module never logs them and the widget never shows
// them.

/** Split the setting into fetchable https URLs, in the order given. */
export function parseLinks(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const out: string[] = [];
  for (const raw of text.split(/\s+/)) {
    const link = normaliseLink(raw);
    if (link) out.push(link);
  }
  return out;
}

/**
 * webcal:// is https:// for our purposes (that's how tvshell's proxy reads
 * it too). Anything that isn't a well-formed https URL afterwards is kept,
 * so it shows up as a calendar that couldn't be loaded instead of silently
 * disappearing, unless it's blank.
 */
export function normaliseLink(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (/^webcal:\/\//i.test(s)) return "https://" + s.slice("webcal://".length);
  return googleEmbedToICal(s) ?? s;
}

/**
 * Google's "embed" link (calendar/embed?src=ID) is a web page, not calendar
 * data. Its calendar's public iCal address is derived from the same ID; it
 * works when the calendar is public. Private calendars need the "Secret
 * address in iCal format", which the widget's message points to.
 */
export function googleEmbedToICal(link: string): string | undefined {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return undefined;
  }
  if (u.hostname !== "calendar.google.com" || !/^\/calendar\/(u\/\d+\/)?embed\/?$/.test(u.pathname)) return undefined;
  const id = u.searchParams.get("src");
  if (!id) return undefined;
  return `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`;
}

/** True for a Google Calendar link that is a web page rather than iCal. */
export function isGooglePageLink(link: string): boolean {
  try {
    const u = new URL(link);
    return u.hostname === "calendar.google.com" && !u.pathname.startsWith("/calendar/ical/");
  } catch {
    return false;
  }
}

/** True when the link can go through ctx.fetch at all. */
export function isFetchable(link: string): boolean {
  try {
    return new URL(link).protocol === "https:";
  } catch {
    return false;
  }
}
