# Faceboard Widget GAS - Freddie Fujiwara

My personal data source for [Faceboard Widget](https://github.com/freddiefujiwara/faceboard-widget).

## Sample

Open the Apps Script Web App URL. It returns public sample JSON.

- `version`: Feed version (1)
- `board`: Board JSON (a static Faceboard face and message)
- `boardUrl`: Link opened when you tap the board
- `launchers`: 16 items in row order, each with `name`, `icon` (HTTPS PNG URL), and `url` (launch target)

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
