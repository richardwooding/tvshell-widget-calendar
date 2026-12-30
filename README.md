# tvshell calendar widget

Your upcoming events, day by day, for the
[tvshell](https://github.com/richardwooding/tvshell) TV home screen. It reads
private iCal links from Google Calendar, iCloud and Outlook; no account
sign-in needed.

- An agenda grouped under **Today**, **Tomorrow**, then the weekday and date.
- Each event shows its time range (or **All day**) and its title, with a
  coloured dot for the calendar it came from (colours follow the order of
  your links).
- Events spanning several days appear on each day they cover; events that
  have ended drop off, and the agenda moves on at midnight.
- Recurring events are expanded properly: RRULE, EXDATE and moved or
  cancelled single occurrences (RECURRENCE-ID). Times are shown in the TV's
  time zone, whatever zone the event was created in.
- If one calendar can't be loaded the others still show, with a note at the
  bottom.

Sizes: 8×6 (default), 6×6, 12×8 and 8×4.

It's interactive: focus the tile and press **OK**, then **Up** and **Down**
scroll through the agenda. **Back** returns to the home screen.

## Install

On the TV's admin page (`http://tvshell.local/admin/`), go to **Widgets** and
install:

```
richardwooding/tvshell-widget-calendar
```

Add `@v0.1.0` to pin a version. Then add it to the layout and paste your
calendar links into its settings.

## Settings

| Setting | Default | |
| --- | --- | --- |
| Calendar links (iCal) | (none) | One link per line. `webcal://` links work. |
| Days to show | 7 | 1 to 31 |
| 24-hour clock | on | Off shows `9–10:30am` |
| Refresh every (minutes) | 15 | At least 5 |

Where to find the links:

- **Google Calendar**: on a computer, open Settings, pick the calendar under
  *Settings for my calendars*, then copy **Secret address in iCal format**
  from *Integrate calendar*.
- **iCloud**: in the Calendar app, share the calendar as a **Public
  Calendar** and copy the `webcal://` link.
- **Outlook / Microsoft 365**: Settings → Calendar → Shared calendars →
  **Publish a calendar**, and copy the ICS link.

## Privacy

These links contain a secret token: anyone who has one can read that
calendar, so treat them like passwords. The widget never shows them or
writes them to the console. They're stored in the TV's settings, and
tvshell's proxy fetches them for the widget; nothing else is contacted. To
revoke a Google link, use *Reset* next to the secret address.

## Develop

`npm install`, then:

- `npm test` runs the unit tests (fixtures in `test/fixtures`, with a fixed
  "now" and `TZ=Africa/Johannesburg`);
- `npm run pack` builds `widget.zip` and its checksum;
- `preview/index.html` mounts the built widget at every size with the
  fixtures: serve the repo root (`python3 -m http.server`) and open
  `/preview/`.

Releases are published by pushing a tag that matches `version` in
`tvshell-widget.json` (for example `v0.1.0`).

This repo started from
[tvshell-widget-template](https://github.com/richardwooding/tvshell-widget-template);
see [docs/widgets.md](https://github.com/richardwooding/tvshell/blob/main/docs/widgets.md)
for the manifest reference and the sandbox rules.

## Licence

MIT. The bundle includes [ical.js](https://github.com/kewisch/ical.js) by
Philipp Kewisch and contributors, under the
[Mozilla Public License 2.0](https://www.mozilla.org/MPL/2.0/); its source is
available from that repository and from npm.
