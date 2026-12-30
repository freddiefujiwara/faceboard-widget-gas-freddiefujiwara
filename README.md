# Faceboard Widget GAS - Freddie Fujiwara

My personal data source for [Faceboard Widget](https://github.com/freddiefujiwara/faceboard-widget).

## Sample

Open the Apps Script Web App URL. It returns public sample JSON.

- `version`: Feed version (1)
- `board`: Board JSON (a static Faceboard face and message)
- `boardUrl`: Link opened when you tap the board
- `launchers`: 16 items in row order, each with `name`, `icon` (HTTPS PNG URL), `type` (app, web, or shortcut), and `url` (launch target)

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

The old Statusboard and Smartboard API is retired in this version. The sample makes no UrlFetch requests.

## Development

```sh
npm install
npm test
```

Deploy to staging first. Use the existing Apps Script deployment ID.

Avatar from [Faceboard UI](https://github.com/freddiefujiwara/faceboard-ui) (static pose).
Sample icons: [Twemoji](https://github.com/twitter/twemoji), graphics licensed CC BY 4.0.
