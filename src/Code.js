// Faceboard Widget sample. Only synthetic public data.
// Avatar: faceboard-ui initial-boards.mjs, 392b1b2 (static pose).
const SAMPLE = {
  version: 1,
  board: {
    schema: 2, demo: true, orientation: "landscape",
    objects: [
      {"id":"background","type":"rect","x":0,"y":0,"w":1200,"h":675,"color":"#E4EBEF"},
      {"id":"halo","type":"ellipse","x":172,"y":160,"w":356,"h":356,"color":"#D5E1E8"},
      {"id":"shadow","type":"ellipse","x":192,"y":181,"w":316,"h":326,"color":"#C9D8E1"},
      {"id":"face","type":"ellipse","x":192,"y":170,"w":316,"h":316,"color":"#F8FAFA"},
      {"id":"left-eye","type":"polygon","x":269,"y":299,"w":39,"h":11,"color":"#466276","points":[[0,0.05],[0.24,0.43],[0.5,0.61],[0.76,0.43],[1,0.05],[0.94,0.45],[0.76,0.83],[0.5,1],[0.24,0.83],[0.06,0.45]]},
      {"id":"right-eye","type":"polygon","x":392,"y":299,"w":39,"h":11,"color":"#466276","points":[[0,0.05],[0.24,0.43],[0.5,0.61],[0.76,0.43],[1,0.05],[0.94,0.45],[0.76,0.83],[0.5,1],[0.24,0.83],[0.06,0.45]]},
      {"id":"left-cheek","type":"ellipse","x":247,"y":340,"w":31,"h":12,"color":"#E2D6D6"},
      {"id":"right-cheek","type":"ellipse","x":422,"y":340,"w":31,"h":12,"color":"#E2D6D6"},
      {"id":"mouth","type":"polygon","x":323,"y":349.4,"w":54,"h":15.2,"color":"#526C7E","points":[[0,0.292],[0.0625,0.3617447901207659],[0.125,0.4288093270705196],[0.1875,0.4906163583045078],[0.25,0.5447906742741908],[0.3125,0.58925038639816],[0.375,0.622286932872785],[0.4375,0.6426307377441549],[0.5,0.6495],[0.5625,0.6426307377441549],[0.625,0.622286932872785],[0.6875,0.5892503863981601],[0.75,0.5447906742741908],[0.8125,0.4906163583045078],[0.875,0.42880932707051966],[0.9375,0.361744790120766],[1,0.29200000000000004],[0.9375,0.39344696744838686],[0.875,0.4909953848298467],[0.8125,0.5808965211701931],[0.75,0.6596955262170048],[0.6875,0.7243641983973237],[0.625,0.7724173569058692],[0.5625,0.8020083458096798],[0.5,0.812],[0.4375,0.8020083458096798],[0.375,0.7724173569058692],[0.3125,0.7243641983973235],[0.25,0.6596955262170047],[0.1875,0.5808965211701931],[0.125,0.4909953848298467],[0.0625,0.3934469674483867]]},
      {"id":"sleep-zzz","type":"text","x":509,"y":210,"w":92,"h":34,"color":"#6C899B","text":"Zzz"},
      {"id":"message","type":"text","x":600,"y":290,"w":540,"h":40,"color":"#314D60","text":"おはようございます。"}
    ]
  },
  boardUrl: "https://github.com/freddiefujiwara/faceboard-widget",
  launchers: [
    {"name":"Pay","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f4b3.png","type":"shortcut","url":"shortcuts://run-shortcut?name=Pay"},
    {"name":"Home.control","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f3e0.png","type":"shortcut","url":"shortcuts://run-shortcut?name=Home.control"},
    {"name":"Self-Dev","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/270f.png","type":"shortcut","url":"shortcuts://run-shortcut?name=Self-Dev"},
    {"name":"Mobility","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f697.png","type":"shortcut","url":"shortcuts://run-shortcut?name=Mobility"},
    {"name":"Photo.Video","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f4f7.png","type":"shortcut","url":"shortcuts://run-shortcut?name=Photo.Video"},
    {"name":"Food.health","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/2615.png","type":"shortcut","url":"shortcuts://run-shortcut?name=Food.health"},
    {"name":"SNS","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/269b.png","type":"shortcut","url":"shortcuts://run-shortcut?name=SNS"},
    {"name":"Development","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f4bb.png","type":"shortcut","url":"shortcuts://run-shortcut?name=Development"},
    {"name":"Calendar","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f4c5.png","type":"web","url":"https://calendar.google.com/"},
    {"name":"Mail","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f4e7.png","type":"web","url":"https://mail.google.com/"},
    {"name":"Maps","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f5fa.png","type":"app","url":"comgooglemaps://"},
    {"name":"Weather","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/26c5.png","type":"web","url":"https://weather.yahoo.co.jp/"},
    {"name":"Tasks","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/2705.png","type":"web","url":"https://tasks.google.com/"},
    {"name":"ChatGPT","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f4ac.png","type":"web","url":"https://chatgpt.com/"},
    {"name":"Gemini","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/2728.png","type":"web","url":"https://gemini.google.com/"},
    {"name":"Claude","icon":"https://raw.githubusercontent.com/twitter/twemoji/v14.0.2/assets/72x72/1f916.png","type":"web","url":"https://claude.ai/"}
  ]
};

// Personal data is never returned by the public sample URL.
function readPrivateFeed(token) {
  const properties = PropertiesService.getScriptProperties();
  const expected = properties.getProperty("WIDGET_FEED_TOKEN");
  const fileId = properties.getProperty("WIDGET_FEED_FILE_ID");
  if (!expected || !fileId || typeof token !== "string" || token !== expected) {
    return {ok: false, error: "unauthorized"};
  }
  try {
    return loadDriveFeed_(fileId);
  } catch (_) {
    return {ok: false, error: "invalid_feed"};
  }
}

// Run only from the Apps Script editor to check authorization and file format.
// The web endpoint never prints Drive errors or private data.
function verifyPrivateFeed() {
  const properties = PropertiesService.getScriptProperties();
  const fileId = properties.getProperty("WIDGET_FEED_FILE_ID");
  if (!fileId || !properties.getProperty("WIDGET_FEED_TOKEN")) {
    throw new Error("Set the widget feed file ID and token first.");
  }
  loadDriveFeed_(fileId);
  console.log("Private widget feed is valid.");
  return true;
}

function loadDriveFeed_(fileId) {
  const raw = DriveApp.getFileById(fileId).getBlob().getDataAsString("UTF-8");
  const feed = JSON.parse(raw);
  if (!feed || feed.version !== 1 || !feed.board || !Array.isArray(feed.board.objects) ||
      !Array.isArray(feed.launchers) || feed.launchers.length !== 16) {
    throw new Error("Invalid widget feed format.");
  }
  return feed;
}

function doGet(e) {
  const action = e?.parameter?.action;
  const token = e?.parameter?.token;
  const body = action && action !== "widget"
    ? {ok: false, error: "unsupported_action"}
    : token === undefined ? SAMPLE : readPrivateFeed(token);
  return ContentService.createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}
