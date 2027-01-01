import type { WidgetContext, WidgetDefinition } from "@richardwooding/tvshell-widget-sdk";
import { buildAgenda, shortTimeLabel, timeLabel, type AgendaDay } from "./agenda";
import { addDays, expand, parseCalendar, startOfDay, type Occurrence } from "./calendar";
import { isFetchable, isGooglePageLink, parseLinks } from "./links";

export interface Settings {
  links: string[];
  days: number;
  format24h: boolean;
  refreshMinutes: number;
}

/** Apply defaults and limits; ctx.settings may be missing keys. */
export function readSettings(s: Readonly<Record<string, unknown>>): Settings {
  return {
    links: parseLinks(s.calendars),
    days: clampInt(s.days, 7, 1, 31),
    format24h: typeof s.format24h === "boolean" ? s.format24h : true,
    refreshMinutes: clampInt(s.refreshMinutes, 15, 5, 24 * 60),
  };
}

function clampInt(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** One colour per calendar, in link order. */
export const PALETTE = ["#4f8cff", "#ff8a4c", "#3ecf8e", "#f5c542", "#c77dff", "#ff5c8a", "#2ec4d6", "#b0b8c4"];

const CSS = `
.cal{box-sizing:border-box;height:100%;padding:var(--tv-gap);display:flex;flex-direction:column;
  --fs:min(9cqh,max(6.4cqh,4.3cqw),5.2cqw);font-size:var(--fs);line-height:1.25}
.cal *{box-sizing:border-box}
.list{flex:1;min-height:0;overflow:hidden;display:grid;grid-template-columns:auto max-content minmax(0,1fr);
  grid-auto-rows:max-content;align-content:start;column-gap:.5em}
.list.more{mask-image:linear-gradient(to bottom,#000 calc(100% - 1.6em),transparent);
  -webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 1.6em),transparent)}
.day{grid-column:1/-1;color:var(--tv-accent);font-weight:600;font-size:.92em;padding:.45em .2em .1em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.day:first-child{padding-top:0}
.row{grid-column:1/-1;display:grid;grid-template-columns:subgrid;align-items:center;padding:.1em .2em;border-radius:.35em}
.dot{width:.55em;height:.55em;border-radius:50%}
.time{color:var(--tv-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.time>.ts,.list.short .time>.tl{display:none}
.list.short .time>.ts{display:inline}
.title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row.sel{background:rgb(255 255 255 / 20%);outline:.1em solid var(--tv-accent);outline-offset:-.1em}
.row.sel>.time{color:var(--tv-text)}
.note{flex:none;color:var(--tv-muted);font-size:.85em;padding-top:.3em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.msg{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 .5em;
  color:var(--tv-muted);font-size:1.05em;line-height:1.3}
`;

interface Result {
  cals?: ReturnType<typeof parseCalendar>;
  failed: boolean;
}

export const widget: WidgetDefinition = {
  mount(root: HTMLElement, ctx: WidgetContext) {
    return mountCalendar(root, ctx);
  },
};

export function mountCalendar(root: HTMLElement, ctx: WidgetContext, clock: () => Date = () => new Date()) {
  const style = document.createElement("style");
  style.textContent = CSS;
  const box = document.createElement("div");
  box.className = "cal";
  root.replaceChildren(style, box);

  let settings = readSettings(ctx.settings);
  let results = new Map<string, Result>();
  let loaded = false;
  let generation = 0;
  let visible = true;
  let entered = false;
  let selected = 0;
  let rows: HTMLElement[] = [];
  let list: HTMLElement | null = null;
  let cache: { key: string; occ: Occurrence[] } | null = null;
  let refreshTimer = 0;
  let tickTimer = 0;
  let midnightTimer = 0;

  async function refresh() {
    const gen = ++generation;
    const links = settings.links;
    if (!links.length) {
      results = new Map();
      loaded = true;
      cache = null;
      render();
      return;
    }
    const next = await Promise.all(
      links.map(async (link): Promise<[string, Result]> => {
        if (!isFetchable(link)) return [link, { failed: true }];
        try {
          const r = await ctx.fetch(link, { headers: { Accept: "text/calendar, */*;q=0.5" } });
          if (!r.ok) throw new Error(`status ${r.status}`);
          return [link, { cals: parseCalendar(await r.text()), failed: false }];
        } catch {
          // Never log the link: it's a secret. Keep the last good copy.
          return [link, { cals: results.get(link)?.cals, failed: true }];
        }
      }),
    );
    if (gen !== generation) return;
    results = new Map(next);
    loaded = true;
    cache = null;
    render();
  }

  function occurrences(now: Date): Occurrence[] {
    const from = startOfDay(now);
    const to = addDays(from, settings.days);
    const key = `${from.getTime()}:${settings.days}`;
    if (cache?.key === key) return cache.occ;
    const occ: Occurrence[] = [];
    settings.links.forEach((link, i) => {
      const cals = results.get(link)?.cals;
      if (cals) occ.push(...expand(cals, from, to, i));
    });
    cache = { key, occ };
    return occ;
  }

  function message(text: string) {
    const m = document.createElement("div");
    m.className = "msg";
    m.textContent = text;
    box.replaceChildren(m);
    rows = [];
    list = null;
  }

  function render() {
    const links = settings.links;
    if (!links.length) return message("Add a calendar link in the editor");
    if (!loaded) return message("Loading calendar…");
    const ok = links.filter((l) => results.get(l)?.cals).length;
    if (!ok) {
      // Google page links (or an embed link whose calendar isn't public)
      // never work: say which address to use instead.
      const google = links.some(
        (l) => isGooglePageLink(l) || (l.startsWith("https://calendar.google.com/calendar/ical/") && l.endsWith("/public/basic.ics")),
      );
      if (google)
        return message(
          "Use the calendar's “Secret address in iCal format” (Google Calendar › Settings › your calendar › Integrate calendar)",
        );
      return message(links.length > 1 ? "Couldn't load calendars" : "Couldn't load calendar");
    }

    const now = clock();
    const days = buildAgenda(occurrences(now), now, settings.days);
    const failed = links.filter((l) => results.get(l)?.failed).length;
    if (!days.length) {
      message(settings.days === 1 ? "Nothing else on today" : `Nothing in the next ${settings.days} days`);
    } else {
      list = renderList(days);
      box.replaceChildren(list);
      fit();
    }
    if (failed) {
      const note = document.createElement("div");
      note.className = "note";
      note.textContent = failed === 1 ? "1 calendar couldn't be loaded" : `${failed} calendars couldn't be loaded`;
      box.append(note);
    }
    selected = Math.min(selected, Math.max(0, rows.length - 1));
    paintSelection();
  }

  /** Start times only when full ranges would take over a quarter of the width. */
  function fit() {
    if (!list) return;
    list.classList.remove("short");
    let widest = 0;
    for (const t of list.querySelectorAll<HTMLElement>(".time")) widest = Math.max(widest, t.offsetWidth);
    list.classList.toggle("short", widest > list.clientWidth / 4);
  }
  const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => fit()) : null;
  resize?.observe(root);

  function renderList(days: AgendaDay[]): HTMLElement {
    const el = document.createElement("div");
    el.className = "list";
    rows = [];
    for (const day of days) {
      const h = document.createElement("div");
      h.className = "day";
      h.textContent = day.label;
      el.append(h);
      for (const item of day.items) {
        const row = document.createElement("div");
        row.className = "row";
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = PALETTE[item.calendar % PALETTE.length];
        const time = document.createElement("span");
        time.className = "time";
        // Both labels; fit() shows the short one when ranges would crowd the titles.
        const tl = document.createElement("span");
        tl.className = "tl";
        tl.textContent = timeLabel(item, settings.format24h);
        const ts = document.createElement("span");
        ts.className = "ts";
        ts.textContent = shortTimeLabel(item, settings.format24h);
        time.append(tl, ts);
        const title = document.createElement("span");
        title.className = "title";
        title.textContent = item.title;
        row.append(dot, time, title);
        el.append(row);
        rows.push(row);
      }
    }
    return el;
  }

  function paintSelection() {
    rows.forEach((r, i) => r.classList.toggle("sel", entered && i === selected));
    if (!list) return;
    if (entered && rows[selected]) {
      const row = rows[selected];
      // Bring the day header along when selecting a day's first event.
      const prev = row.previousElementSibling as HTMLElement | null;
      const top = prev?.classList.contains("day") ? prev : row;
      const base = list.getBoundingClientRect().top - list.scrollTop;
      const em = parseFloat(getComputedStyle(list).fontSize) || 16;
      // Leave room for the fade at the bottom unless this is the last row.
      const fade = selected < rows.length - 1 ? 1.6 * em : 0;
      const y0 = top.getBoundingClientRect().top - base;
      const y1 = row.getBoundingClientRect().bottom - base + fade;
      if (selected === 0) list.scrollTop = 0;
      else if (y0 < list.scrollTop) list.scrollTop = y0;
      else if (y1 > list.scrollTop + list.clientHeight) list.scrollTop = y1 - list.clientHeight;
    } else if (!entered) {
      list.scrollTop = 0;
    }
    const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 2;
    list.classList.toggle("more", !atEnd);
  }

  function schedule() {
    clearInterval(refreshTimer);
    clearTimeout(tickTimer);
    clearTimeout(midnightTimer);
    if (!visible) return;
    refreshTimer = window.setInterval(() => void refresh(), settings.refreshMinutes * 60_000);
    // Re-render on each minute boundary so finished events drop off.
    const tick = () => {
      render();
      tickTimer = window.setTimeout(tick, 60_000 - (clock().getTime() % 60_000) + 50);
    };
    tickTimer = window.setTimeout(tick, 60_000 - (clock().getTime() % 60_000) + 50);
    // And at midnight, so "Today" moves on.
    const midnight = () => {
      const now = clock();
      const next = addDays(startOfDay(now), 1).getTime() - now.getTime() + 500;
      midnightTimer = window.setTimeout(() => {
        cache = null;
        render();
        midnight();
      }, next);
    };
    midnight();
  }

  render();
  void refresh();
  schedule();

  const offs = [
    ctx.onSettings((s) => {
      const prev = settings;
      settings = readSettings(s);
      cache = null;
      if (prev.links.join("\n") !== settings.links.join("\n")) {
        loaded = false;
        results = new Map();
      }
      render();
      void refresh();
      schedule();
    }),
    ctx.onVisibility((v) => {
      visible = v;
      if (v) {
        render();
        void refresh();
      }
      schedule();
    }),
    ctx.onSize(() => paintSelection()),
    ctx.onEnter(() => {
      entered = true;
      selected = 0;
      paintSelection();
    }),
    ctx.onExit(() => {
      entered = false;
      selected = 0;
      paintSelection();
    }),
    // Keys this widget can't use (Left/Right, Up on the first event, Down on
    // the last, anything while loading) return false: tvshell then leaves the
    // widget and moves on, so the remote never seems dead.
    ctx.onKey((key) => {
      if (!entered || !rows.length) return false;
      if (key === "ArrowDown" && selected < rows.length - 1) selected++;
      else if (key === "ArrowUp" && selected > 0) selected--;
      else return false;
      paintSelection();
      return true;
    }),
  ];

  return () => {
    generation++;
    clearInterval(refreshTimer);
    clearTimeout(tickTimer);
    clearTimeout(midnightTimer);
    offs.forEach((off) => off());
    resize?.disconnect();
  };
}
