import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WidgetContext } from "@richardwooding/tvshell-widget-sdk";
import { mountCalendar, readSettings } from "../src/widget";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const NOW = new Date("2026-12-30T06:00:00Z"); // Wed 30 Dec, 08:00 local

type Handler = (v: never) => void;

function fakeCtx(settings: Record<string, unknown>, routes: Record<string, string | number>) {
  const handlers: Record<string, Set<Handler>> = {};
  const on = (name: string) => (cb: Handler) => {
    (handlers[name] ??= new Set()).add(cb);
    return () => handlers[name].delete(cb);
  };
  const fetched: string[] = [];
  const ctx = {
    id: "io.github.richardwooding.calendar",
    instanceId: "t1",
    settings,
    theme: { accent: "#4f8cff" },
    size: { w: 8, h: 6, width: 440, height: 300 },
    interactive: true,
    onSettings: on("settings"),
    onSize: on("size"),
    onFocus: on("focus"),
    onEnter: on("enter"),
    onExit: on("exit"),
    onKey: on("key"),
    onVisibility: on("visibility"),
    exit: vi.fn(),
    asset: (p: string) => p,
    fetch: vi.fn(async (url: string) => {
      fetched.push(url);
      const body = routes[url];
      if (body === undefined) throw new Error("refused");
      if (typeof body === "number") return new Response("nope", { status: body });
      return new Response(body, { status: 200 });
    }),
  };
  const emit = (name: string, v?: unknown) => handlers[name]?.forEach((h) => h(v as never));
  return { ctx: ctx as unknown as WidgetContext & { settings: Record<string, unknown> }, emit, fetched };
}

const GOOGLE = "https://calendar.google.com/calendar/ical/me%40example.com/private-secret/basic.ics";
const ICLOUD = "https://p42-caldav.icloud.com/published/2/secret-token";

async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.useRealTimers();
});

function mount(settings: Record<string, unknown>, routes: Record<string, string | number> = {}) {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const f = fakeCtx(settings, routes);
  cleanup = mountCalendar(root, f.ctx, () => NOW);
  return { root, ...f };
}

const text = (root: HTMLElement) => root.querySelector(".cal")!.textContent ?? "";

describe("settings", () => {
  it("applies defaults and limits", () => {
    expect(readSettings({})).toEqual({ links: [], days: 7, format24h: true, refreshMinutes: 15 });
    expect(readSettings({ days: 99, refreshMinutes: 1, format24h: false }).days).toBe(31);
    expect(readSettings({ refreshMinutes: 1 }).refreshMinutes).toBe(5);
  });
});

describe("mount", () => {
  it("asks for a link before anything is set", async () => {
    const { root, ctx } = mount({});
    await settle();
    expect(text(root)).toBe("Add a calendar link in the editor");
    expect(ctx.fetch).not.toHaveBeenCalled();
  });

  it("renders the agenda from two calendars, with a dot per calendar", async () => {
    const { root, fetched } = mount(
      { calendars: `${GOOGLE}\nwebcal://p42-caldav.icloud.com/published/2/secret-token` },
      { [GOOGLE]: fixture("google.ics"), [ICLOUD]: fixture("icloud.ics") },
    );
    expect(text(root)).toBe("Loading calendar…");
    await settle();
    expect(fetched).toEqual([GOOGLE, ICLOUD]);
    const days = [...root.querySelectorAll(".day")].map((d) => d.textContent);
    expect(days.slice(0, 2)).toEqual(["Today", "Tomorrow"]);
    const titles = [...root.querySelectorAll(".title")].map((t) => t.textContent);
    expect(titles).toContain("Release deploy");
    expect(titles).toContain("Gym");
    expect(titles).not.toContain("Early run (already over)");
    const dots = new Set([...root.querySelectorAll<HTMLElement>(".dot")].map((d) => d.style.background));
    expect(dots.size).toBe(2);
    // The secret links never reach the screen.
    expect(root.innerHTML).not.toContain("secret");
  });

  it("keeps working calendars when one fails, and says so", async () => {
    const { root } = mount(
      { calendars: `${GOOGLE}\n${ICLOUD}` },
      { [GOOGLE]: 404, [ICLOUD]: fixture("icloud.ics") },
    );
    await settle();
    expect(root.querySelectorAll(".row").length).toBeGreaterThan(0);
    expect(root.querySelector(".note")?.textContent).toBe("1 calendar couldn't be loaded");
  });

  it("shows a readable error when nothing loads", async () => {
    const { root } = mount({ calendars: GOOGLE }, { [GOOGLE]: "<html>Sign in</html>" });
    await settle();
    expect(text(root)).toBe("Couldn't load calendar");
  });

  it("reads a Google embed link as the calendar's public iCal address", async () => {
    const embed = "https://calendar.google.com/calendar/embed?src=team%40example.com&ctz=Africa%2FJohannesburg";
    const ical = "https://calendar.google.com/calendar/ical/team%40example.com/public/basic.ics";
    const { root, fetched } = mount({ calendars: embed }, { [ical]: fixture("google.ics") });
    await settle();
    expect(fetched).toEqual([ical]);
    expect(root.querySelectorAll(".row").length).toBeGreaterThan(0);
  });

  it("says which address to use when a Google page link doesn't work", async () => {
    const embed = "https://calendar.google.com/calendar/embed?src=private%40example.com";
    const { root } = mount({ calendars: embed }, {});
    await settle();
    expect(text(root)).toMatch(/Secret address in iCal format/);
  });

  it("does not put event text into HTML", async () => {
    const ics = fixture("icloud.ics").replace("SUMMARY:Dentist", "SUMMARY:<img src=x onerror=alert(1)>");
    const { root } = mount({ calendars: ICLOUD }, { [ICLOUD]: ics });
    await settle();
    expect(root.querySelector("img")).toBeNull();
    expect([...root.querySelectorAll(".title")].map((t) => t.textContent)).toContain("<img src=x onerror=alert(1)>");
  });

  it("re-fetches when the links change", async () => {
    const { root, ctx, emit } = mount({ calendars: ICLOUD }, { [ICLOUD]: fixture("icloud.ics"), [GOOGLE]: fixture("google.ics") });
    await settle();
    expect(text(root)).not.toContain("Release deploy");
    emit("settings", { calendars: GOOGLE, format24h: false });
    await settle();
    expect(text(root)).toContain("Release deploy");
    expect(text(root)).toContain("2–3pm");
    expect(ctx.fetch).toHaveBeenCalledTimes(2);
  });

  it("moves a highlight with Up and Down only while entered", async () => {
    const { root, emit } = mount({ calendars: GOOGLE }, { [GOOGLE]: fixture("google.ics") });
    await settle();
    const selected = () => [...root.querySelectorAll(".row")].findIndex((r) => r.classList.contains("sel"));
    emit("key", "ArrowDown");
    expect(selected()).toBe(-1);
    emit("enter");
    expect(selected()).toBe(0);
    emit("key", "ArrowDown");
    emit("key", "ArrowDown");
    expect(selected()).toBe(2);
    emit("key", "ArrowUp");
    expect(selected()).toBe(1);
    emit("exit");
    expect(selected()).toBe(-1);
  });

  it("says when there's nothing coming up", async () => {
    const empty = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
    const { root } = mount({ calendars: GOOGLE, days: 3 }, { [GOOGLE]: empty });
    await settle();
    expect(text(root)).toBe("Nothing in the next 3 days");
  });
});
