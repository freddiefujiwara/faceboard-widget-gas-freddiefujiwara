# Faceboard Widget GAS - Freddie Fujiwara

My personal data source for [Faceboard Widget](https://github.com/freddiefujiwara/faceboard-widget).

## Sample

Open the Apps Script Web App URL. It returns public sample JSON.

- `version`: Feed version (1)
- `slots`: the screen components in order. The sample is a `board` slot
  (Board JSON, a static Faceboard face and message, with a tap `url`)
  followed by an `icon-grid` slot with 16 launchers in row order, each
  with `name`, `icon` (HTTPS PNG URL), `type` (app, web, or shortcut),
  and `url` (launch target)

Slots are the only feed form. Legacy top-level `board`, `boardUrl`,
`launchers`, `mode` and `columns` fields are not read; if a Drive feed
file still contains them, they are dropped from the response.

Every board slot in the response carries a `palette`: one board
plus a light/dark color mapping table
(`{light:{"#from":"#to"},dark:{...}}`), whatever the pattern
(board plus icon grid, full board, board plus text grid, several
boards). The server generates it on the common feed path from the
board's colors, so a regenerated or hand-edited board cannot lose
it and mix with the grid and native chrome of the other scheme.
Known colors map to hand-picked pairs; other colors mirror in HSL
lightness from the authored scheme. A palette already in the Drive
file wins entry by entry and is only completed where it is missing
a color or a side.

Grid separator lines are off: every `icon-grid`/`text-grid` slot in
the response carries `"gridLines":false`, including the sample,
unless the Drive feed file explicitly sets `"gridLines":true` on
that slot. The server adds the field on the response path only; it
does not edit the Drive file.

To choose where tapping the board opens, set `url` on the board slot
in the Drive feed file. It takes the same forms as a launcher `url`
(HTTPS, native app scheme, or `shortcuts://run-shortcut?name=...`).
The server preserves it as-is while refreshing the board objects;
without it, a board tap falls through to the widget's default action.

### Launcher types

- `app`: a native app URL, e.g. `comgooglemaps://` (Google Maps).
- `web`: an HTTPS web page, e.g. `https://github.com/`.
- `shortcut`: `shortcuts://run-shortcut?name=Development` (the shortcut must exist on the phone).

The first two rows match the actual installed file names in the [Shortcuts release](https://github.com/freddiefujiwara/shortcuts/releases/tag/latest), without the .shortcut extension. The last two rows keep app and web examples.
The shortcut names in the URLs do not end in a period. On my iPhone, adding a period to the installed shortcut name is a temporary workaround for an external launch issue. This is not a change to the URL format.

Clients must only open URLs on a user tap. The client decides how to open each type. Actual launch behavior needs a device test.

There is no private data in the sample. The plain Web App URL always returns the sample.

## Personal feed

1. Save a copy of the JSON feed as a private Google Drive file, for example `faceboard-widget-feed.json`.
2. In Apps Script Project Settings, set `WIDGET_FEED_FILE_ID` to the file ID and `WIDGET_FEED_TOKEN` to a long random token. Keep the file and token private. Do not commit either value.
3. Run `verifyPrivateFeed` in the Apps Script editor. Authorize read-only Google Drive access when Google asks. The execution log should say the feed is valid.
4. Set the widget feed URL to the deployed Web App URL plus `?token=YOUR_TOKEN`.
5. Edit the same Drive file. The next request reads the current file. No code change or deploy is needed.

The file must follow the feed contract above. A wrong token or invalid file returns an error, so the client can keep its last good cached feed. The public sample never reads the Drive file. Keep the token URL private, including in logs and screenshots.

The old Statusboard and Smartboard data API is retired in this version. The sample makes no UrlFetch requests.

### SNS unread counts

The personal dashboard can show unread X, Instagram and Threads counts from the existing Reader GAS. It uses the old script properties `READER_GAS_URL` (Apps Script /exec URL) and `READER_GAS_TOKEN` (dedicated statusboard token). Do not commit these values.

Run `verifyReaderSummary` in the Apps Script editor if Google asks to authorize external requests or if the counts are unavailable. It only reports whether the connection works.

The private board slot must contain the three text objects `sns-row-0-col-0`, `sns-row-0-col-1` and `sns-row-0-col-2`. The server replaces only their text. It does not edit the Drive file, the icon-grid slot or other board objects. Zero is a real count; unavailable values show —. The result is cached for 15 minutes to reduce requests. The plain sample URL never reads Reader GAS. Each outbound attempt is recorded in the previous Pacific-day counters. Cache hits use no UrlFetch calls. The existing dedicated `URLFETCH_STATS_TOKEN` also enables the read-only `action=urlfetch_stats` endpoint; the widget token cannot read statistics. The day buckets are not a rolling 24-hour quota balance.

### Live personal dashboard

For the current minimalist board, the existing Statusboard script properties are reused: `WEATHER_GAS_URL/TOKEN`, `EVENTS_GAS_URL/TOKEN`, `HEALTH_GAS_URL/TOKEN`, `SOCIAL_GAS_URL/TOKEN`, `ASSET_GAS_URL/TOKEN`, and `READER_GAS_URL/TOKEN`. Weather and assets use their RSS actions. Calendar, health, social and Reader use the token-gated summary actions. The SNS comments tile keeps the existing Reader RSS unread counts (`snsUnreadBySns`), not a new comments metric.

The server refreshes all configured sources on the next authenticated request after a 15-minute cache expires. It updates only the named objects of the current private board slot. It does not change the Drive file or launcher URLs. The update time is the source fetch time; incomplete data is marked as partial and missing values show —. Other board layouts remain unchanged. The public sample never requests private sources.

Each outbound request attempt is counted in the same Pacific-day UrlFetch counter, including each item in a batch. A cache hit costs zero UrlFetch calls.

## Development

```sh
npm install
npm test
```

`npm test` is the merge gate: CI runs it on every pull request,
with 100% line / function / branch coverage thresholds for the
code under test (`src/Code.js`, loaded by the tests; workflow
definitions and the live Apps Script runtime are outside that
scope). The suite includes feed-contract tests that check every
delivery shape (sample, normal, sleeping, morning graphs,
fallbacks, dashboard without sources) against the client /
simulator contract and the real client `validFeed` (the
faceboard-widget repo, pinned to a commit as a devDependency),
merge-gate tests that pin the CI wiring itself (test job on
pull requests, coverage thresholds, deploy only after a green
test job and never for a pull request), deploy-shell tests that
execute the deploy job's shell with a stubbed clasp, a test
pinning the whole `appsscript.json` manifest, mutation tests
for the load-bearing rules in `src/Code.js` (time boundaries,
auth, palette cap, gridLines, invalid time, feed version), and
icon tests pinning the sample icon URLs and the monoline PNG
set. Remote icon URLs answering 200 is a live check and is
deliberately not part of CI.
Requiring the `test` check before merging is a GitHub branch
protection setting (Settings > Branches or Rulesets, require
status checks, select `test`).

Deploy to staging first. Use the existing Apps Script deployment ID.

Avatar from [Faceboard UI](https://github.com/freddiefujiwara/faceboard-ui) (static pose).
Sample icons: [Twemoji](https://github.com/twitter/twemoji), graphics licensed CC BY 4.0.

### Time-of-day patterns

The private feed switches by Asia/Tokyo time (start inclusive, end
exclusive), decided on the server at generation time:

- 22:00-04:00: a full-screen portrait sleeping face
  (`theme:"system"` with a palette).
- 07:00-08:00: two graph boards, yesterday's hourly activity
  (with estimated-sleep, out and work bands) above the sleep
  7-day moving average for the last 30 days. Both slots tap
  through to Settings (`prefs:root`). "Yesterday" is the day
  before the generation date, recomputed on every request in
  the window, so the date rolls over at midnight and the graphs
  shown at 07:00 always describe the previous day.
- Otherwise: the normal board plus 16-icon grid. When the Drive
  file's slots currently hold the graphs, the normal pattern is
  rebuilt from the legacy `board`/`boardUrl`/`launchers` still
  stored in the file; those fields are never sent to the client.

The generation time is an argument, so any pattern can be
tested without waiting: `readPrivateFeed(token, now)` accepts a
`Date`, epoch milliseconds, an epoch-milliseconds string or an
ISO string with offset (for example `2030-01-02T07:30:00+09:00`),
and the authenticated feed URL takes the same value as its `at`
parameter (`?token=<redacted>&at=2030-01-02T07:30:00%2B09:00`).
The time pattern, graph "yesterday" and dashboard date all
follow it. Omitting it uses the current time, which is the
production behavior; an unreadable value returns
`{ok:false,error:"invalid_time"}` instead of silently using
now. The public sample ignores `at`.

Graph numbers are read at generation time from a health
spreadsheet. Set the `HEALTH_SPREADSHEET_ID` script property to
its ID (do not commit the value) and run `verifyGraphSource` in
the Apps Script editor once to authorize read-only spreadsheet
access and check the sheet names
(`chat_activity_daily_hours`, `sleep_estimates`, `home_segments`,
`work_segments`). Without the property, or when the sheet cannot
be read, the morning pattern keeps the Drive file's two board
slots unchanged instead of failing. Night and morning patterns
make no UrlFetch requests.
