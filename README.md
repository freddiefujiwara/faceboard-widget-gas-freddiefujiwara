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

The first two rows match my eight Shortcuts menus. The last two rows keep app and web examples.
The shortcut names in the URLs do not end in a period. On my iPhone, adding a period to the installed shortcut name is a temporary workaround for an external launch issue. This is not a change to the URL format.

Clients must only open URLs on a user tap. The client decides how to open each type. Actual launch behavior needs a device test.

There is no private data in the sample. A real personal feed must be authenticated.

The old Statusboard and Smartboard API is retired in this version. The sample makes no UrlFetch requests.

## Development

```sh
npm install
npm test
```

Deploy to staging first. Use the existing Apps Script deployment ID.

Avatar from [Faceboard UI](https://github.com/freddiefujiwara/faceboard-ui) (static pose).
Sample icons: [Twemoji](https://github.com/twitter/twemoji), graphics licensed CC BY 4.0.
