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
  return s;
}

/** True when the link can go through ctx.fetch at all. */
export function isFetchable(link: string): boolean {
  try {
    return new URL(link).protocol === "https:";
  } catch {
    return false;
  }
}
