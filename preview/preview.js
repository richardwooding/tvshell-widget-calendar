import widget from "../dist/index.js";

const fixtures = {
  "https://calendar.google.com/calendar/ical/me/private-x/basic.ics": "../test/fixtures/google.ics",
  "https://p42-caldav.icloud.com/published/2/x": "../test/fixtures/icloud.ics",
};
const BOTH = Object.keys(fixtures).join("\n");

const cases = [
  // A tall, narrow card as a 1080p TV shows it (a 3-column page).
  { w: 6, h: 6, px: [776, 894], settings: { calendars: BOTH } },
  { w: 8, h: 6, settings: { calendars: BOTH } },
  { w: 6, h: 6, settings: { calendars: BOTH } },
  { w: 12, h: 8, settings: { calendars: BOTH, format24h: false } },
  { w: 8, h: 4, settings: { calendars: BOTH }, enter: 3 },
  { w: 8, h: 6, settings: { calendars: BOTH + "\nhttps://broken.example.com/x.ics" }, enter: 9 },
  { w: 6, h: 6, settings: {} },
  { w: 8, h: 4, settings: { calendars: "https://broken.example.com/x.ics" } },
];

for (const c of cases) {
  const fig = document.createElement("figure");
  const cap = document.createElement("figcaption");
  cap.textContent = `${c.w}×${c.h}${c.enter !== undefined ? " entered" : ""}`;
  const card = document.createElement("div");
  card.className = "card";
  card.style.width = `${c.px ? c.px[0] : c.w * 55}px`;
  card.style.height = `${c.px ? c.px[1] : c.h * 50}px`;
  const tile = document.createElement("div");
  tile.className = "tile";
  card.append(tile);
  fig.append(cap, card);
  document.getElementById("wrap").append(fig);
  const ls = {};
  const on = (n) => (cb) => ((ls[n] ??= []).push(cb), () => {});
  const ctx = {
    settings: c.settings, theme: { accent: "#4f8cff" }, size: { w: c.w, h: c.h }, interactive: true,
    onSettings: on("s"), onSize: on("z"), onFocus: on("f"), onEnter: on("enter"), onExit: on("exit"),
    onKey: on("key"), onVisibility: on("v"), exit() {}, asset: (p) => p,
    fetch: async (url) => {
      const f = fixtures[url];
      if (!f) throw new Error("refused");
      return fetch(f);
    },
  };
  const root = document.createElement("div");
  root.style.cssText = "width:100%;height:100%";
  tile.append(root);
  widget.mount(root, ctx);
  if (c.enter !== undefined) {
    setTimeout(() => {
      ls.enter?.forEach((f) => f());
      for (let i = 0; i < c.enter; i++) ls.key?.forEach((f) => f("ArrowDown"));
    }, 300);
  }
}
