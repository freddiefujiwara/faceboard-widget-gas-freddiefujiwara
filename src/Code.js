// Faceboard Widget data source (Apps Script web app).
//
// One file on purpose: clasp pushes src/ as-is, and the test suite
// loads src/Code.js directly in a vm with mocked Apps Script
// services, so everything the endpoint needs lives here. Sections:
//   1. small shared helpers
//   2. public sample feed (synthetic data only)
//   3. board palettes (light/dark color mapping for every board)
//   4. time-of-day patterns and the morning graphs
//   5. private feed loading and the web endpoint
//   6. SNS unread counts and UrlFetch metering
//   7. live personal dashboard
//
// Personal data is never returned by the public sample URL, and no
// personal values, URLs or tokens are in this code: they live in
// script properties and the private Drive feed file.

// ------------------------------------------------------------------
// 1. Small shared helpers
// ------------------------------------------------------------------

const DAY_MS = 86400000;
const CACHE_SECONDS = 900; // reader/dashboard snapshots: 15 minutes
const LOCK_WAIT_MS = 100;
// Source GAS endpoints are only ever called at their canonical
// web-app URL, so a dedicated token is never sent to another host.
const GAS_EXEC_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

// ISO string shifted to Asia/Tokyo wall time (still ends in "Z";
// only the date/time fields are read, never the zone).
function jstIso_(value) {
  return new Date(new Date(value).getTime() + 9 * 3600000).toISOString();
}
function jstDate_(value) {
  return jstIso_(value).slice(0, 10);
}
function minutesOfIso_(iso) {
  return Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
}
function validNumber_(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function countValue_(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function dateKey_(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
    ? value.slice(0, 10) : null;
}
function shortDate_(iso) {
  return iso.slice(5, 7).replace(/^0/, "") + "/" +
    iso.slice(8, 10).replace(/^0/, "");
}
function safeText_(value, max) {
  const chars = Array.from(String(value).trim().replace(/\s+/g, " "));
  return chars.length > max
    ? chars.slice(0, max - 1).join("") + "…" : chars.join("");
}
function signed_(value) {
  if (value === null) return "—";
  if (value === 0) return "±0";
  return value > 0 ? "+" + value : String(value).replace("-", "−");
}
function isHexColor_(value) {
  return typeof value === "string" && HEX_COLOR.test(value);
}
function round1_(value) {
  return Math.round(value * 10) / 10;
}
function round4_(value) {
  return Math.round(value * 10000) / 10000;
}

// A configured source GAS endpoint ("<PREFIX>_GAS_URL" /
// "<PREFIX>_GAS_TOKEN" script properties), or null when unset or
// not a canonical web-app URL.
function gasSource_(properties, prefix, action) {
  const url = properties.getProperty(prefix + "_GAS_URL");
  const token = properties.getProperty(prefix + "_GAS_TOKEN");
  if (!url || !token || !GAS_EXEC_URL.test(url)) return null;
  return {url, token,
    endpoint: url + "?action=" + action +
      "&token=" + encodeURIComponent(token)};
}

// Cache key that also invalidates when the configuration revision
// (the material: day, URLs, tokens) changes, without storing any
// of it in plain text.
function cacheKey_(prefix, material) {
  return prefix + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, material));
}

// Read a JSON snapshot from the script cache, producing and caching
// it on a miss. The lock keeps concurrent widget refreshes from
// fetching twice; a request that cannot take the lock, or any
// cache/lock failure, returns null instead of fetching unguarded.
// Producers cache even their failure shape, so a broken source is
// retried at most once per CACHE_SECONDS while warm.
function cachedJson_(key, produce) {
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(key);
    if (cached !== null) return JSON.parse(cached);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(LOCK_WAIT_MS)) return null;
    try {
      const afterLock = cache.get(key);
      if (afterLock !== null) return JSON.parse(afterLock);
      const value = produce();
      cache.put(key, JSON.stringify(value), CACHE_SECONDS);
      return value;
    } finally {
      lock.releaseLock();
    }
  } catch (_) {
    return null;
  }
}

// ------------------------------------------------------------------
// 2. Public sample feed. Only synthetic public data.
// Avatar: faceboard-ui initial-boards.mjs, 392b1b2 (static pose).
// ------------------------------------------------------------------

const SAMPLE = {
  version: 1,
  slots: [
    {
      type: "board",
      weight: 430,
      url: "https://github.com/freddiefujiwara/faceboard-widget",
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
      }
    },
    {
      type: "icon-grid", weight: 770, columns: 4, gridLines: false,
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
    }
  ]
};

// ------------------------------------------------------------------
// 3. Board palettes
//
// Every board slot ships a palette (one board plus a light/dark
// color mapping table), whatever the pattern: dashboard board plus
// icon grid, full board, board plus text grid, several boards.
// The client resolves one scheme for the whole screen; a board
// without a palette keeps its authored colors and mixes with the
// grid and native chrome of the other scheme. Generating the
// table here, on the common feed path, means a regenerated or
// hand-edited board cannot lose it. Known colors (the dashboard,
// the sample face, the sleeping face, the client chrome) map to
// hand-picked pairs; any other color is mirrored in HSL lightness
// from the authored scheme, which is read from the board's first
// colored object (its background in every pattern we ship).
// ------------------------------------------------------------------

const BOARD_COLOR_PAIRS = {
  // Dashboard board, authored dark.
  "#17242D": ["#FFFFFF", "#172833"],
  "#354953": ["#D9D9D9", "#354953"],
  "#78909D": ["#5A5A5A", "#78909D"],
  "#9CBEC2": ["#3F6B5E", "#9CBEC2"],
  "#A7B9C3": ["#444444", "#A7B9C3"],
  "#B0D7C5": ["#1F6B45", "#B0D7C5"],
  "#F2F5F5": ["#1A1A1A", "#F2F5F5"],
  // Sample / sleeping face, authored light.
  "#E4EBEF": ["#E4EBEF", "#202124"],
  "#D5E1E8": ["#D5E1E8", "#2E3134"],
  "#C9D8E1": ["#C9D8E1", "#151719"],
  "#F8FAFA": ["#F8FAFA", "#33373B"],
  "#466276": ["#466276", "#E8E8E6"],
  "#E2D6D6": ["#E2D6D6", "#7D6468"],
  "#526C7E": ["#526C7E", "#E8E8E6"],
  "#6C899B": ["#6C899B", "#B8BCBE"],
  "#314D60": ["#314D60", "#F5F5F3"],
  "#FFFFFF": ["#FFFFFF", "#172833"],
  "#EDEDEA": ["#EDEDEA", "#2E3134"],
  "#D8D8D4": ["#D8D8D4", "#151719"],
  "#2B2B2B": ["#2B2B2B", "#E8E8E6"],
  "#555555": ["#555555", "#B8BCBE"],
  "#1A1A1A": ["#1A1A1A", "#F5F5F3"],
  // Client chrome colors, if a board uses them.
  "#172833": ["#FFFFFF", "#172833"],
  "#D6E5EC": ["#1A1A1A", "#D6E5EC"],
  "#121A20": ["#FFFFFF", "#172833"],
  "#A8BCC6": ["#444444", "#A8BCC6"],
  "#24313A": ["#D9D9D9", "#24313A"]
};

function rgbOf_(color) {
  return [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255);
}

function mirroredColor_(color) {
  const [r, g, b] = rgbOf_(color);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let hue = 0;
  if (d) {
    if (max === r) hue = ((g - b) / d) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  const lightness = (max + min) / 2;
  const saturation = d ? d / (1 - Math.abs(2 * lightness - 1)) : 0;
  // Mirror the lightness; desaturate near-white/near-black so a
  // tinted background becomes neutral instead of blue- or
  // brown-tinted in the other scheme.
  const mirroredLightness = 1 - lightness;
  const mirroredSaturation = saturation *
    (lightness < 0.15 || lightness > 0.85 ? 0.25 : 0.8);
  const chroma = (1 - Math.abs(2 * mirroredLightness - 1)) *
    mirroredSaturation;
  const x = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
  const m = mirroredLightness - chroma / 2;
  const segment = [[chroma, x, 0], [x, chroma, 0], [0, chroma, x],
    [0, x, chroma], [x, 0, chroma], [chroma, 0, x]][
    Math.floor(hue / 60) % 6];
  return "#" + segment.map(v =>
    Math.round((v + m) * 255).toString(16).padStart(2, "0")
  ).join("").toUpperCase();
}

function boardColors_(slot) {
  const colors = [];
  const seen = new Set();
  for (const object of slot.board.objects) {
    const color = object?.color;
    if (isHexColor_(color) && !seen.has(color.toLowerCase())) {
      seen.add(color.toLowerCase());
      colors.push(color);
    }
  }
  return colors;
}

function boardPalette_(slot) {
  const palette = {light: {}, dark: {}};
  const colors = boardColors_(slot);
  if (colors.length) {
    const base = rgbOf_(colors[0]);
    const authoredDark = (Math.max(...base) + Math.min(...base)) / 2 < 0.5;
    for (const color of colors) {
      const pair = BOARD_COLOR_PAIRS[color.toUpperCase()] ||
        (authoredDark ? [mirroredColor_(color), color]
                      : [color, mirroredColor_(color)]);
      palette.light[color] = pair[0];
      palette.dark[color] = pair[1];
    }
  }
  // An authored table wins over the generated one, entry by entry,
  // so a hand-tuned palette in the Drive file is preserved and
  // only completed where it is missing a color or a side. Invalid
  // entries are dropped instead of rejecting the whole feed.
  const authored = slot.palette;
  if (authored && typeof authored === "object" && !Array.isArray(authored)) {
    for (const side of ["light", "dark"]) {
      const table = authored[side];
      if (!table || typeof table !== "object" || Array.isArray(table)) {
        continue;
      }
      for (const [from, to] of Object.entries(table)) {
        if (isHexColor_(from) && isHexColor_(to) &&
            Object.keys(palette[side]).length < 64) {
          palette[side][from] = to;
        }
      }
    }
  }
  return palette;
}

function addBoardPalettes_(feed) {
  for (const slot of feed.slots) {
    if (slot.type === "board") slot.palette = boardPalette_(slot);
  }
  return feed;
}

// ------------------------------------------------------------------
// 4. Time-of-day patterns (Asia/Tokyo, start inclusive, end
// exclusive): 22:00-04:00 sleeping face, 07:00-08:00 yesterday's
// activity and sleep moving-average graphs, otherwise the normal
// board plus icon grid. The generation time is an argument
// everywhere on the private-feed path (readPrivateFeed(token,
// now), and the token URL's at parameter), so tests and the
// simulator can ask for any time of day without waiting or
// mocking the clock; omitting it uses the current time, which is
// the production behavior. The Drive file stays the private
// definition: the normal pattern is its board+grid slots, or
// rebuilt from the legacy board/launchers still stored in the
// file when the slots currently hold the graphs. Graph numbers
// are read at generation time from the health spreadsheet named
// by the HEALTH_SPREADSHEET_ID script property; no personal
// values or identifiers are in this code. Without that property
// (or when the sheet cannot be read) the morning pattern keeps
// the Drive file's two board slots as they are, so the screen
// never breaks.
// ------------------------------------------------------------------

// Normalize the optional generation-time argument: omitted means
// now; a Date, epoch milliseconds, an epoch-milliseconds string
// or an ISO string (with offset, e.g. 2030-01-02T07:30:00+09:00)
// are accepted. Anything else is a TypeError, never a silent
// fallback to the current time, so a mistyped test time cannot
// pass as the real pattern.
function resolveNow_(now) {
  if (now === undefined || now === null) return Date.now();
  const ms = typeof now?.getTime === "function" ? now.getTime()
    : typeof now === "number" ? now
    : typeof now === "string"
      ? (/^\d+$/.test(now.trim()) ? Number(now.trim()) : Date.parse(now))
      : NaN;
  if (!Number.isFinite(ms)) {
    throw new TypeError("now must be a Date, epoch milliseconds or ISO string");
  }
  return ms;
}

function timePattern_(now) {
  const minutes = minutesOfIso_(jstIso_(now));
  if (minutes >= 22 * 60 || minutes < 4 * 60) return "sleep";
  if (minutes >= 7 * 60 && minutes < 8 * 60) return "graphs";
  return "normal";
}

function sleepingFaceSlot_() {
  const eye = [[0, 0], [0.5, 1], [1, 0], [0.5, 0.55]];
  return {
    type: "board", weight: 1200,
    board: {
      schema: 2, demo: true, orientation: "portrait",
      objects: [
        {id: "background", type: "rect", x: 0, y: 0, w: 675, h: 1200, color: "#FFFFFF"},
        {id: "halo", type: "ellipse", x: 88, y: 320, w: 500, h: 500, color: "#EDEDEA"},
        {id: "shadow", type: "ellipse", x: 118, y: 365, w: 440, h: 454, color: "#D8D8D4"},
        {id: "face", type: "ellipse", x: 118, y: 350, w: 440, h: 440, color: "#F8FAFA"},
        {id: "left-eye", type: "polygon", x: 225, y: 530, w: 54, h: 15, color: "#2B2B2B", points: eye},
        {id: "right-eye", type: "polygon", x: 396, y: 530, w: 54, h: 15, color: "#2B2B2B", points: eye},
        {id: "left-cheek", type: "ellipse", x: 195, y: 587, w: 43, h: 17, color: "#E2D6D6"},
        {id: "right-cheek", type: "ellipse", x: 438, y: 587, w: 43, h: 17, color: "#E2D6D6"},
        {id: "mouth", type: "polygon", x: 300, y: 599, w: 75, h: 21, color: "#2B2B2B",
         points: [[0, 0], [0.5, 1], [1, 0], [0.5, 0.4]]},
        {id: "sleep-zzz", type: "text", x: 475, y: 285, w: 140, h: 56, color: "#555555", text: "Zzz"},
        {id: "message", type: "text", x: 183, y: 880, w: 340, h: 44, color: "#1A1A1A", text: "おやすみなさい"}
      ]
    }
  };
}

function normalSlots_(feed) {
  if (feed.slots.some(slot => slot.type === "icon-grid")) return feed.slots;
  const legacy = feed._legacy;
  if (legacy && Array.isArray(legacy.board?.objects) &&
      Array.isArray(legacy.launchers) && legacy.launchers.length) {
    const board = {type: "board", weight: 430, board: legacy.board};
    if (typeof legacy.boardUrl === "string" && legacy.boardUrl) {
      board.url = legacy.boardUrl;
    }
    return [board,
      {type: "icon-grid", weight: 770, columns: 4,
       launchers: legacy.launchers}];
  }
  return feed.slots;
}

// Spreadsheet cell coercion: Sheets returns numbers, strings or
// Date objects depending on the cell format, so every graph input
// goes through one of these.
function cellNumber_(value) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}
function cellDate_(value) {
  if (value && typeof value.getTime === "function") {
    return jstDate_(value.getTime());
  }
  return dateKey_(String(value));
}
function cellMinute_(value) {
  if (value && typeof value.getTime === "function") {
    return minutesOfIso_(jstIso_(value.getTime()));
  }
  if (typeof value === "number") return Math.round(value * 1440);
  const match = String(value).match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
function sheetRows_(book, name) {
  const sheet = book.getSheetByName(name);
  return sheet ? sheet.getDataRange().getValues().slice(1) : [];
}
function durationText_(minutes) {
  const hours = Math.floor(minutes / 60), rest = Math.round(minutes % 60);
  return hours ? hours + "時間" + (rest ? rest + "分" : "") : rest + "分";
}
function clockText_(minute) {
  return String(Math.floor(minute / 60)).padStart(2, "0") + ":" +
    String(Math.round(minute % 60)).padStart(2, "0");
}

function activityHours_(book, yesterday) {
  const hours = Array(24).fill(0);
  let rows = 0;
  for (const row of sheetRows_(book, "chat_activity_daily_hours")) {
    if (cellDate_(row[0]) !== yesterday) continue;
    const hour = cellNumber_(row[1]), count = cellNumber_(row[2]);
    if (hour === null || count === null || hour < 0 || hour > 23) continue;
    hours[Math.floor(hour)] += count;
    rows++;
  }
  return {hours, rows};
}

function sleepRows_(book, yesterday) {
  return sheetRows_(book, "sleep_estimates")
    .map(row => ({date: cellDate_(row[0]), start: row[1],
      end: cellMinute_(row[2]), minutes: cellNumber_(row[3])}))
    .filter(row => row.date && row.date <= yesterday && row.minutes !== null)
    .sort((a, b) => a.date < b.date ? -1 : 1);
}

// Background bands behind the activity bars: estimated sleep from
// midnight to waking, plus out/work segments. Bands carry their
// own caption so the board renderer only lays them out.
function graphBands_(book, yesterday, sleepRows) {
  const bands = [];
  const wake = sleepRows.find(row => row.date === yesterday);
  if (wake && wake.end !== null && wake.end > 0) {
    bands.push({kind: "sleep", start: 0, end: Math.min(wake.end, 1440),
      minutes: wake.minutes,
      caption: "推定睡眠（" + clockText_(cellMinute_(wake.start) ?? 0) +
        "–" + clockText_(wake.end) + "、" + durationText_(wake.minutes) + "）"});
  }
  const segmentSheets = [
    ["home_segments", "out", "out", "外出"],
    ["work_segments", "work", "work", "勤務"]
  ];
  for (const [sheet, state, kind, label] of segmentSheets) {
    for (const row of sheetRows_(book, sheet)) {
      if (cellDate_(row[0]) !== yesterday || row[3] !== state) continue;
      const start = cellNumber_(row[1]), end = cellNumber_(row[2]);
      if (start === null || end === null || end <= start) continue;
      const from = Math.max(0, start), to = Math.min(1440, end);
      bands.push({kind, start: from, end: to, minutes: to - from,
        caption: label + "（" + clockText_(from) + "–" + clockText_(to) +
          "、" + durationText_(to - from) + "）"});
    }
  }
  return bands.sort((a, b) => a.start - b.start);
}

function sleepMovingAverage_(sleepRows) {
  const recent = sleepRows.slice(-36);
  const points = [];
  for (let i = 6; i < recent.length; i++) {
    const sum = recent.slice(i - 6, i + 1)
      .reduce((total, row) => total + row.minutes, 0);
    points.push({date: recent[i].date, value: Math.round(sum / 7)});
  }
  return points.slice(-30);
}

function graphData_(properties, now) {
  const id = properties.getProperty("HEALTH_SPREADSHEET_ID");
  if (!id) return null;
  try {
    const book = SpreadsheetApp.openById(id);
    const yesterday = jstDate_(now - DAY_MS);
    const activity = activityHours_(book, yesterday);
    const sleepRows = sleepRows_(book, yesterday);
    if (!activity.rows || sleepRows.length < 7) return null;
    return {
      date: yesterday,
      hours: activity.hours,
      bands: graphBands_(book, yesterday, sleepRows),
      points: sleepMovingAverage_(sleepRows)
    };
  } catch (_) {
    return null;
  }
}

// Both morning graphs share one geometry and a three-color taste:
// background, text and a single accent (bands differ only by the
// accent's opacity), matching the normal board's palette.
const GRAPH = {
  background: "#17242D", text: "#F2F5F5", accent: "#9CBEC2",
  x: 92, width: 1060, y: 186, height: 370
};
const BAND_KINDS = {
  sleep: {legend: "淡い帯＝推定睡眠", alpha: 0.16, label: "睡眠"},
  out: {legend: "濃い帯＝外出", alpha: 0.34, label: "外出"},
  work: {legend: "中間の帯＝勤務", alpha: 0.24, label: "勤務"}
};

function graphText_(id, text, x, y, w, h, alpha, align) {
  const object = {id, type: "text", text, x, y, w, h, color: GRAPH.text};
  if (alpha !== null) object.alpha = alpha;
  if (align) object.align = align;
  return object;
}
function graphBoard_(objects) {
  return {schema: 2, demo: true, orientation: "landscape", objects};
}
function graphHeader_(title, titleWidth, subtitle) {
  return [
    {id: "bg", type: "rect", x: 0, y: 0, w: 1200, h: 675,
     color: GRAPH.background},
    graphText_("title", title, 48, 30, titleWidth, 58, null),
    graphText_("subtitle", subtitle, 50, 100, 1100, 36, 0.62)
  ];
}

function activityBoard_(data) {
  const {x: x0, width, y: y0, height} = GRAPH;
  const total = data.hours.reduce((sum, count) => sum + count, 0);
  const maxCount = Math.max(...data.hours);
  const maxHour = data.hours.indexOf(maxCount);
  const step = Math.max(10, Math.ceil(maxCount / 15) * 5);
  const top = step * 3;
  const legend = [...new Set(
    data.bands.map(band => BAND_KINDS[band.kind].legend))]
    .concat("棒＝活動量").join("　");
  const objects = graphHeader_("昨日の活動時間", 720,
    data.date + " 時間帯別の活動量（回） 合計" + total +
    "回 最大" + maxHour + "時台" + maxCount + "回");
  objects.push(graphText_("legend", legend, 50, 140, 1100, 34, 0.62));

  data.bands.forEach((band, index) => {
    objects.push({id: "band" + index, type: "rect",
      x: round1_(x0 + width * band.start / 1440), y: y0,
      w: round1_(width * (band.end - band.start) / 1440),
      h: height, color: GRAPH.accent, alpha: BAND_KINDS[band.kind].alpha});
  });
  objects.push({id: "axis", type: "rect", x: x0, y: y0 + height,
    w: width, h: 2, color: GRAPH.accent, alpha: 0.5});
  for (let i = 0; i <= 3; i++) {
    objects.push(graphText_("ylab" + i * step, String(i * step), 18,
      y0 + height - height * i / 3 - 17, 62, 34, 0.62, "center"));
  }
  const slotWidth = width / 24;
  data.hours.forEach((count, hour) => {
    if (!count) return;
    const barHeight = Math.max(3, height * count / top);
    objects.push({id: "bar" + hour, type: "rect",
      x: round1_(x0 + slotWidth * hour + 7),
      y: round1_(y0 + height - barHeight),
      w: round1_(slotWidth - 14),
      h: round1_(barHeight), color: GRAPH.accent});
  });
  for (let hour = 0; hour < 24; hour += 3) {
    objects.push(graphText_("xlab" + hour, hour + "時",
      round1_(x0 + slotWidth * hour - 14), y0 + height + 14,
      round1_(slotWidth + 28), 34, 0.62, "center"));
  }
  data.bands.filter(band => band.minutes >= 60)
    .sort((a, b) => b.minutes - a.minutes).slice(0, 4)
    .forEach((band, index) => {
      const center = x0 + width * (band.start + band.end) / 2880;
      objects.push(graphText_("bandlab" + index,
        BAND_KINDS[band.kind].label + " " + durationText_(band.minutes),
        round1_(Math.min(922, Math.max(48, center - 115))),
        index % 2 ? 230 : 194, 230, 32, null, "center"));
    });
  const caption = kind => {
    const parts = data.bands.filter(band => band.kind === kind)
      .map(band => band.caption);
    return parts.length > 4
      ? parts.slice(0, 4).join("／") + "／他" + (parts.length - 4) + "件"
      : parts.join("／");
  };
  objects.push(graphText_("caption1",
    (caption("sleep") || "推定睡眠なし") + "　" +
    (caption("work") || "勤務帯はなし"), 50, 606, 1100, 26, 0.62));
  objects.push(graphText_("caption2", caption("out") || "外出なし",
    50, 638, 1100, 26, 0.62));

  // Board JSON allows at most 50 objects: drop band labels first,
  // then the narrowest bands, until the board fits.
  while (objects.length > 50) {
    const label = objects.findIndex(object =>
      object.id.startsWith("bandlab"));
    if (label >= 0) { objects.splice(label, 1); continue; }
    const bands = objects.filter(object => /^band\d+$/.test(object.id));
    const smallest = bands.sort((a, b) => a.w - b.w)[0];
    objects.splice(objects.indexOf(smallest), 1);
  }
  return graphBoard_(objects);
}

function normalizedPolygon_(id, x, y, w, h, alpha, points) {
  const object = {id, type: "polygon",
    x: round1_(x), y: round1_(y), w: round1_(w), h: round1_(h),
    color: GRAPH.accent,
    points: points.map(([a, b]) => [round4_(a), round4_(b)])};
  if (alpha !== null) object.alpha = alpha;
  return object;
}

function sleepBoard_(data) {
  const {x: x0, width, y: y0, height} = GRAPH;
  const points = data.points, latest = points[points.length - 1];
  const yOf = value => y0 + height -
    height * (Math.min(390, Math.max(270, value)) - 270) / 120;
  const coords = points.map((point, index) =>
    [x0 + width * index / (points.length - 1), yOf(point.value)]);
  const objects = graphHeader_("睡眠時間（7日移動平均）", 820,
    "直近" + points.length + "日 " + points[0].date + "〜" + latest.date +
    " 最新" + latest.value + "分（" + (latest.value / 60).toFixed(1) +
    "時間）");

  for (let value = 270; value <= 390; value += 30) {
    objects.push({id: "grid" + value, type: "rect", x: x0, y: yOf(value),
      w: width, h: 2, color: GRAPH.accent, alpha: 0.35});
    objects.push(graphText_("ylab" + value, (value / 60).toFixed(1), 8,
      yOf(value) - 17, 72, 34, 0.62, "center"));
  }
  const area = coords.map(([x, y]) => [(x - x0) / width, (y - y0) / height])
    .concat([[1, 1], [0, 1]]);
  objects.push(normalizedPolygon_("area", x0, y0, width, height, 0.22, area));

  // The line is a thin ribbon polygon around the points.
  const ribbon = coords.map(([x, y]) => [x, y - 5])
    .concat(coords.slice().reverse().map(([x, y]) => [x, y + 5]));
  const rx = Math.min(...ribbon.map(point => point[0]));
  const ry = Math.min(...ribbon.map(point => point[1]));
  const rw = Math.max(...ribbon.map(point => point[0])) - rx;
  const rh = Math.max(...ribbon.map(point => point[1])) - ry;
  objects.push(normalizedPolygon_("line", rx, ry, rw, rh, null,
    ribbon.map(([x, y]) => [(x - rx) / rw, (y - ry) / rh])));

  const [lastX, lastY] = coords[coords.length - 1];
  objects.push({id: "lastdot", type: "ellipse", x: lastX - 11,
    y: lastY - 11, w: 22, h: 22, color: GRAPH.accent});
  const labelIndexes = points.length === 30 ? [0, 7, 14, 21, 29]
    : [0, points.length - 1];
  for (const index of labelIndexes) {
    objects.push(graphText_("xlab" + index,
      points[index].date.slice(5).replace("-", "/"),
      round1_(coords[index][0] - 55), y0 + height + 14,
      110, 34, 0.62, "center"));
  }
  return graphBoard_(objects);
}

function applyTimePattern_(feed, properties, now) {
  const pattern = timePattern_(now);
  feed.theme = "system";
  delete feed.direction;
  if (pattern === "sleep") {
    feed.slots = [sleepingFaceSlot_()];
    delete feed.widgetUrl;
  } else if (pattern === "graphs") {
    const data = graphData_(properties, now);
    if (data) {
      feed.slots = [
        {type: "board", weight: 600, url: "prefs:root",
         board: activityBoard_(data)},
        {type: "board", weight: 600, url: "prefs:root",
         board: sleepBoard_(data)}
      ];
      delete feed.widgetUrl;
    } else if (feed.slots.length === 2 &&
        feed.slots.every(slot => slot.type === "board")) {
      // No sheet data: keep the Drive file's two boards as they are.
      delete feed.widgetUrl;
    } else {
      feed.slots = normalSlots_(feed);
    }
  } else {
    feed.slots = normalSlots_(feed);
  }
  delete feed._legacy;
  return pattern;
}

// Run only from the Apps Script editor to authorize spreadsheet
// read access for the morning graphs and check the sheet names.
function verifyGraphSource() {
  const id = PropertiesService.getScriptProperties()
    .getProperty("HEALTH_SPREADSHEET_ID");
  if (!id) throw new Error("Set HEALTH_SPREADSHEET_ID first.");
  const book = SpreadsheetApp.openById(id);
  for (const name of ["chat_activity_daily_hours", "sleep_estimates",
      "home_segments", "work_segments"]) {
    if (!book.getSheetByName(name)) throw new Error("Missing sheet: " + name);
  }
  console.log("Graph source spreadsheet is readable.");
  return true;
}

// ------------------------------------------------------------------
// 5. Private feed loading and the web endpoint
// ------------------------------------------------------------------

const SLOT_TYPES = ["board", "icon-grid", "text-grid", "text"];

function loadDriveFeed_(fileId) {
  const raw = DriveApp.getFileById(fileId).getBlob()
    .getDataAsString("UTF-8");
  const feed = JSON.parse(raw);
  if (!feed || feed.version !== 1 || !Array.isArray(feed.slots) ||
      !feed.slots.every(slot => SLOT_TYPES.includes(slot?.type)) ||
      !feed.slots.some(slot =>
        slot.type === "board" && Array.isArray(slot.board?.objects))) {
    throw new Error("Invalid widget feed format.");
  }
  // Slots are the only form now. Keep the legacy board/launchers
  // in memory only, so the normal pattern can be rebuilt when the
  // slots currently hold another pattern; they are dropped from
  // the response and never go stale on screen.
  feed._legacy = {board: feed.board, boardUrl: feed.boardUrl,
    launchers: feed.launchers};
  for (const key of ["board", "boardUrl", "launchers", "mode", "columns"]) {
    delete feed[key];
  }
  return feed;
}

// The board the client actually draws: the first board slot.
function boardObjects_(feed) {
  return feed.slots.find(slot => slot.type === "board").board.objects;
}

// Grid separator lines are off in this feed: every grid slot ships
// gridLines:false unless the Drive file explicitly asks for lines
// with gridLines:true. Doing it here, on the common private-feed
// path, means a regenerated or hand-edited Drive file cannot
// quietly bring the lines back. The Drive file itself is not
// edited, and nothing else about the slots changes.
function hideGridLines_(feed) {
  for (const slot of feed.slots) {
    if ((slot.type === "icon-grid" || slot.type === "text-grid") &&
        slot.gridLines !== true) {
      slot.gridLines = false;
    }
  }
  return feed;
}

// now is the optional generation time (see resolveNow_); the
// dashboard date, graph "yesterday" and time pattern all follow
// it, so one argument reproduces a whole delivery.
function readPrivateFeed(token, now) {
  const properties = PropertiesService.getScriptProperties();
  const expected = properties.getProperty("WIDGET_FEED_TOKEN");
  const fileId = properties.getProperty("WIDGET_FEED_FILE_ID");
  if (!expected || !fileId || typeof token !== "string" ||
      token !== expected) {
    return {ok: false, error: "unauthorized"};
  }
  let at;
  try {
    at = resolveNow_(now);
  } catch (_) {
    return {ok: false, error: "invalid_time"};
  }
  try {
    const loaded = loadDriveFeed_(fileId);
    const pattern = applyTimePattern_(loaded, properties, at);
    const feed = hideGridLines_(addBoardPalettes_(loaded));
    if (pattern !== "normal") return feed;
    return isLiveDashboard_(boardObjects_(feed))
      ? addDashboardData_(feed, properties, at)
      : addSnsUnread_(feed, properties);
  } catch (_) {
    return {ok: false, error: "invalid_feed"};
  }
}

// Run only from the Apps Script editor to check authorization and
// file format. The web endpoint never prints Drive errors or
// private data.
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

function doGet(e) {
  const action = e?.parameter?.action;
  const token = e?.parameter?.token;
  // at only takes effect on the authenticated private feed; the
  // public sample is static and ignores it.
  const at = e?.parameter?.at;
  let body;
  if (action === "urlfetch_stats") {
    body = readerUrlFetchStats_(token);
  } else if (action && action !== "widget") {
    body = {ok: false, error: "unsupported_action"};
  } else if (token === undefined) {
    body = addBoardPalettes_(JSON.parse(JSON.stringify(SAMPLE)));
  } else {
    body = readPrivateFeed(token, at);
  }
  return ContentService.createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

// ------------------------------------------------------------------
// 6. SNS unread counts and UrlFetch metering
//
// The old Statusboard used reader-gas statusboard_summary with
// these existing script properties. Only the authenticated
// personal dashboard can request it. Keep the current Drive file
// and all slots unchanged.
// ------------------------------------------------------------------

const SNS_UNREAD_FIELDS = {
  "sns-row-0-col-0": "x",
  "sns-row-0-col-1": "instagram",
  "sns-row-0-col-2": "threads"
};

function normalizeSnsUnread_(input) {
  const counts = {};
  for (const name of Object.values(SNS_UNREAD_FIELDS)) {
    counts[name] = countValue_(input?.[name]);
  }
  return counts;
}

function fetchReaderSnsUnread_(properties, endpoint) {
  let counts;
  try {
    recordWidgetUrlFetch_(properties, 1);
    const response = UrlFetchApp.fetch(endpoint,
      {muteHttpExceptions: true});
    if (response.getResponseCode() === 200) {
      const body = JSON.parse(response.getContentText());
      if (body?.ok === true) counts = normalizeSnsUnread_(body.snsUnreadBySns);
    }
  } catch (_) {
    // A failed request is unknown, not zero; never log credentials
    // or response bodies.
  }
  return counts || normalizeSnsUnread_(null);
}

function getReaderSnsUnread_(properties) {
  const source = gasSource_(properties, "READER", "statusboard_summary");
  if (!source) return null;
  const key = cacheKey_("reader-sns-v1:", source.url + "\n" + source.token);
  const counts = cachedJson_(key,
    () => fetchReaderSnsUnread_(properties, source.endpoint));
  return counts === null ? null : normalizeSnsUnread_(counts);
}

function addSnsUnread_(feed, properties) {
  const targets = boardObjects_(feed).filter(object =>
    object && object.type === "text" &&
    Object.prototype.hasOwnProperty.call(SNS_UNREAD_FIELDS, object.id));
  if (targets.length !== 3) return feed;
  const counts = getReaderSnsUnread_(properties);
  for (const object of targets) {
    const value = counts?.[SNS_UNREAD_FIELDS[object.id]];
    object.text = value === null || value === undefined
      ? "—" : String(value);
  }
  return feed;
}

// Editor only: validate the old connection without disclosing its
// settings.
function verifyReaderSummary() {
  const counts = getReaderSnsUnread_(
    PropertiesService.getScriptProperties());
  if (!counts || Object.values(counts).every(value => value === null)) {
    throw new Error("Reader summary unavailable. Check the existing " +
      "Reader URL, token and authorization.");
  }
  console.log("Reader summary connection is valid.");
  return true;
}

// Count each attempted outbound fetch, under the same lock that
// protects the cache miss. Keep the previous script's Pacific-day
// key/return format. These are day buckets, not a rolling
// 24-hour quota balance.
const URLFETCH_COUNT_PREFIX = "urlfetch_count_";

function storedCount_(value) {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function recordWidgetUrlFetch_(properties, count) {
  const date = Utilities.formatDate(
    new Date(), "America/Los_Angeles", "yyyy-MM-dd");
  const key = URLFETCH_COUNT_PREFIX + date;
  properties.setProperty(key,
    String((storedCount_(properties.getProperty(key)) ?? 0) + count));
  const cutoff = new Date(date + "T00:00:00Z");
  cutoff.setUTCDate(cutoff.getUTCDate() - 13);
  const cutoffKey = cutoff.toISOString().slice(0, 10);
  for (const k of Object.keys(properties.getProperties())) {
    if (/^urlfetch_count_\d{4}-\d{2}-\d{2}$/.test(k) &&
        k.slice(URLFETCH_COUNT_PREFIX.length) < cutoffKey) {
      properties.deleteProperty(k);
    }
  }
}

function readerUrlFetchStats_(token) {
  if (typeof token !== "string" || !token) return {ok: false};
  try {
    const properties = PropertiesService.getScriptProperties();
    const expected = properties.getProperty("URLFETCH_STATS_TOKEN");
    if (!expected || token !== expected) return {ok: false};
    const counts = {};
    const all = properties.getProperties();
    for (const key of Object.keys(all).sort()) {
      const match = /^urlfetch_count_(\d{4}-\d{2}-\d{2})$/.exec(key);
      if (!match) continue;
      const count = storedCount_(all[key]);
      if (count !== null) counts[match[1]] = count;
    }
    return {ok: true, counts};
  } catch (_) {
    return {ok: false};
  }
}

// ------------------------------------------------------------------
// 7. Live personal dashboard. The named slots are a presentation
// contract, not a new widget protocol. Unrelated Board JSONs
// remain editable as-is. Each section comes from an existing
// source GAS; a section that cannot be fetched stays null and
// renders as "—" / "未取得", never as invented numbers.
// ------------------------------------------------------------------

const DASHBOARD_SOURCE_ACTIONS = {
  weather: "rss", events: "statusboard_summary",
  health: "statusboard_summary", social: "statusboard_summary",
  asset: "dashboard_rss", reader: "statusboard_summary"
};
const DASHBOARD_FIELDS = [
  "date", "updated", "weather-icon", "weather-primary-value",
  "weather-condition", "weather-secondary-0-value",
  "health-primary-label", "health-primary-value",
  "health-secondary-0-label", "health-secondary-0-value",
  "social-primary-label", "social-primary-value",
  "social-secondary-0-value", "sns-title",
  "sns-row-0-col-0", "sns-row-0-col-1", "sns-row-0-col-2",
  "agenda-row-0-col-0", "agenda-row-0-col-1",
  "agenda-row-1-col-0", "agenda-row-1-col-1",
  "agenda-row-2-col-0", "agenda-row-2-col-1",
  "agenda-row-3-col-0", "agenda-row-3-col-1"
];

function isLiveDashboard_(objects) {
  const byId = new Map(
    objects.filter(Boolean).map(object => [object.id, object]));
  return DASHBOARD_FIELDS.every(id =>
    byId.get(id)?.type === (id === "weather-icon" ? "image" : "text"));
}

// The legacy weather and asset summaries use existing RSS
// endpoints. Only extract the displayed metrics; never cache the
// whole private RSS.
function xmlText_(value) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
}

function rssItems_(xml) {
  return Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/g), match =>
    Object.fromEntries(["title", "description", "guid"].map(tag => {
      const m = match[1].match(
        new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">"));
      return [tag, m ? xmlText_(m[1]) : ""];
    })));
}

function weatherData_(xml, today) {
  const item = rssItems_(xml).find(it => it.guid === "weather-" + today);
  if (!item) return null;
  const pop = item.title.match(/💧\s*(\d+(?:\.\d+)?)%\s*$/);
  const temp = item.title.match(
    /(-?\d+(?:\.\d+)?|\?)\s*°\s*\/\s*(-?\d+(?:\.\d+)?|\?)\s*°/);
  const jma = item.description.match(
    /気温（熊谷）：最低\s*(-?\d+(?:\.\d+)?|—)℃?\s*(?:（[^）]*）)?\s*\/\s*最高\s*(-?\d+(?:\.\d+)?|—)℃?/);
  let max = temp ? Number(temp[1]) : NaN;
  if (!Number.isFinite(max) && jma) max = Number(jma[2]);
  if (!Number.isFinite(max)) {
    const hours = Array.from(item.description.matchAll(
      /^\s*\d{1,2}時\s+(-?\d+(?:\.\d+)?)℃/gm), m => Number(m[1]));
    if (hours.length) max = Math.max(...hours);
  }
  const summary = item.title.replace(/^[^\s]+\s+/, "")
    .replace(/(-?\d+(?:\.\d+)?|\?)\s*°\s*\/\s*(-?\d+(?:\.\d+)?|\?)\s*°/, "")
    .replace(/💧\s*\d+(?:\.\d+)?%\s*$/, "").trim()
    .replace(/くもり|曇り/g, "曇").replace(/晴れ/g, "晴")
    .replace(/\s+/g, "");
  return {
    summary: summary || null,
    tempMax: validNumber_(max),
    precipChance: pop ? Number(pop[1]) : null
  };
}

function assetData_(xml) {
  const item = rssItems_(xml)[0];
  if (!item) return null;
  const m = (item.description + "\n" + item.title).match(
    /前日比\s*[+-±]¥[\d,]+\s*[（(]([+-±]?\d+(?:\.\d+)?)%[）)]/);
  return m ? {deltaPercent: Number(m[1].replace("±", ""))} : null;
}

function eventData_(body, now) {
  if (!Array.isArray(body.upcoming)) return null;
  return body.upcoming
    .filter(row =>
      row && typeof row.title === "string" && row.title.trim() &&
      typeof row.start === "string" &&
      Number.isFinite(Date.parse(row.start)) &&
      Date.parse(row.start) >= now)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .slice(0, 8)
    .map(row => ({start: row.start, title: safeText_(row.title, 16)}));
}

function parseDashboardSource_(name, body, today, now) {
  if (name === "weather") return weatherData_(body, today);
  if (name === "asset") return assetData_(body);
  const data = JSON.parse(body);
  if (!data || data.ok === false) return null;
  if (name === "events") return eventData_(data, now);
  if (name === "health") {
    return {
      steps: countValue_(data.stepsPreviousDay),
      stepsAsOf: dateKey_(data.stepsAsOf),
      sleep: countValue_(data.sleepMinutes),
      sleepAsOf: dateKey_(data.sleepAsOf)
    };
  }
  if (name === "reader") return normalizeSnsUnread_(data.snsUnreadBySns);
  return {
    followers: countValue_(data.followers),
    delta: validNumber_(data.followersDelta)
  };
}

function configuredDashboardSources_(properties) {
  const configured = [];
  for (const [name, action] of Object.entries(DASHBOARD_SOURCE_ACTIONS)) {
    const source = gasSource_(properties, name.toUpperCase(), action);
    if (source) configured.push({name, url: source.endpoint});
  }
  return configured;
}

function fetchDashboardSnapshot_(properties, configured, day, now) {
  const snapshot = {asOf: now, weather: null, events: null, health: null,
    social: null, asset: null, reader: null};
  try {
    recordWidgetUrlFetch_(properties, configured.length);
    const responses = UrlFetchApp.fetchAll(configured.map(entry =>
      ({url: entry.url, muteHttpExceptions: true})));
    configured.forEach((entry, i) => {
      try {
        if (responses[i].getResponseCode() === 200) {
          snapshot[entry.name] = parseDashboardSource_(
            entry.name, responses[i].getContentText(), day, now);
        }
      } catch (_) { /* section unavailable */ }
    });
  } catch (_) {
    // All sections unavailable: cache the failure snapshot, not
    // repeated requests.
  }
  return snapshot;
}

function getDashboardSnapshot_(properties, now) {
  const day = jstDate_(now);
  const configured = configuredDashboardSources_(properties);
  if (!configured.length) return null;
  const key = cacheKey_("widget-dashboard-v1:",
    day + "\n" + JSON.stringify(configured));
  return cachedJson_(key,
    () => fetchDashboardSnapshot_(properties, configured, day, now));
}

function renderAgenda_(byId, events, now, date) {
  for (let i = 0; i < 4; i++) {
    const row = events?.[i];
    const time = byId.get("agenda-row-" + i + "-col-0");
    const label = byId.get("agenda-row-" + i + "-col-1");
    if (!row) {
      time.text = "—";
      label.text = i === 0 ? (events ? "予定なし" : "予定未取得") : "";
      continue;
    }
    const start = jstIso_(row.start);
    const sameDay = start.slice(0, 10) === date;
    time.text = sameDay
      ? start.slice(11, 16)
      : shortDate_(start) + " " + start.slice(11, 16);
    if (!sameDay) { time.w = 290; time.h = 34; }
    label.text = safeText_(row.title, 12);
  }
}

function renderDashboard_(feed, snapshot, now) {
  const byId = new Map(boardObjects_(feed).map(object => [object.id, object]));
  const set = (id, text) => { byId.get(id).text = text; };
  const date = jstDate_(now);
  set("date", shortDate_(date));

  const weather = snapshot?.weather;
  const events = snapshot?.events?.filter(
    row => Date.parse(row.start) >= now);
  const health = snapshot?.health;
  const social = snapshot?.social;
  const asset = snapshot?.asset;
  const comments = normalizeSnsUnread_(snapshot?.reader);

  const full = weather?.summary && weather.tempMax !== null &&
    weather.precipChance !== null && Array.isArray(events) &&
    health?.steps !== null && health?.steps !== undefined &&
    health.sleep !== null &&
    social?.followers !== null && social?.followers !== undefined &&
    social.delta !== null &&
    asset?.deltaPercent !== null && asset?.deltaPercent !== undefined &&
    Object.values(comments).every(v => v !== null);
  const any = weather || events || health || social || asset ||
    snapshot?.reader;
  const stamp = snapshot ? jstIso_(snapshot.asOf).slice(11, 16) : "";
  set("updated", stamp
    ? stamp + (full ? " 更新" : any ? " 一部取得" : " 取得失敗")
    : "取得待ち");

  renderAgenda_(byId, events, now, date);

  const temp = weather?.tempMax;
  set("weather-primary-value",
    temp === undefined || temp === null ? "—" : temp + "°");
  set("weather-condition", safeText_(weather?.summary || "未取得", 6));
  const rain = weather?.precipChance;
  set("weather-secondary-0-value",
    rain === undefined || rain === null ? "—" : "降水 " + rain + "%");
  byId.get("weather-icon").src = weatherIcon_(weather?.summary);

  const steps = health?.steps;
  const previous = jstDate_(now - DAY_MS);
  const stepsDate = health?.stepsAsOf;
  set("health-primary-label", stepsDate === previous
    ? "昨日の歩数"
    : "歩数" + (stepsDate ? " " + shortDate_(stepsDate) : ""));
  set("health-primary-value", steps === undefined || steps === null
    ? "—" : steps.toLocaleString("en-US"));
  const sleep = health?.sleep;
  set("health-secondary-0-label",
    "推定睡眠" + (health?.sleepAsOf
      ? " " + shortDate_(health.sleepAsOf) : ""));
  set("health-secondary-0-value", sleep === undefined || sleep === null
    ? "—"
    : Math.floor(sleep / 60) + "h " +
      String(sleep % 60).padStart(2, "0") + "m");

  const followers = social?.followers;
  set("social-primary-label", "フォロワー " + signed_(social?.delta ?? null));
  set("social-primary-value", followers === undefined || followers === null
    ? "—" : followers.toLocaleString("en-US"));
  const pct = asset?.deltaPercent ?? null;
  set("social-secondary-0-value", pct === null ? "—" : signed_(pct) + "%");

  set("sns-title", "SNS コメント");
  for (const [id, name] of Object.entries(SNS_UNREAD_FIELDS)) {
    set(id, comments[name] === null ? "—" : String(comments[name]));
  }
  return feed;
}

function addDashboardData_(feed, properties, now) {
  const at = resolveNow_(now);
  return renderDashboard_(feed, getDashboardSnapshot_(properties, at), at);
}

const DASHBOARD_WEATHER_ICONS = {"sun":"data:image/png;base64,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","cloud":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAKM0lEQVR42u1aa2wc1RU+585r3+vYXgJFKj9atVWDUlws8cN5zCYmrlLkCtBuoagNhCSokaiqtkj9Q8aLVImKlgpEIyUOKY8i6LiUKlGN/Eh2YhJaYKkRIpXojwgQjyS2Y3sfs/O69/SHd6njOokJDrHT/aT9tTNz53733HO+890BaKCBBhpooIH/W+DlGJSIzhoXEelyESB/UQMZRAwsi60aGyNE5LP/M01TOp5KIei6yCGKKyrETNOU5q64WSgk9wwNJfcMDSXNQiE5NzpM05SuiC1ARFgP797Dr9zICG5jqvw1wXmn4DMLzSQGTJKGhRf8WyD8ZfuGtW/OvXfZEUBEjDEmiAiePfbaRiJ6gBC7FEUBIoJqpXLW9eFoFBARfN8HJBpAxEd+2HHTIUQEIQTDS7gt2KLvdcNgiCjW7dol77eOPi8p6jDKcpdXdQK7VPKrlQqEo1GIxuMQjcchHI1CtVIBu1TyvaoToCx3SYo6vN86+vy6XbtkRBSGYbBlEQGmaUrZbJbvHcjfEIpFnmaStNquVDgCiEgsrniuAyTENOdiGIjO1EpAsySxTmQsqWohsMslnwBYJBqVBOdvO2V7y46u9Fv1Zy9ZAgzDYLlcTuweGLgqEkkcVzSttVIserKiqLKiAAgx4HneIy0r4m/e2tY2Nfvel0ZHmyYmSzeqqvoAMNYV+D4Evu9FEwnVd91x2y6u2tnVdbo+xpIjgIiwr6+PfRKLybFw/LlQNHp7pVh0Q+Gwxnkwzonu2rZ+zeDskqhbFgMAsOaUvn1Hjm6SEJ+TJLnVqVbdaCKhOZXKi+Vq6a5ryuUgk8mIxUyOi0JAPp+X0+l0sO/wyM9WtKZ+O3H6lKdqmgqAE15Q7dyRTr+Vz+flsbExmm8CdQJTqRSm0+lgbz5/gyqHhwGoxXNdr+Wqlerk+NjPt21Y92h9rCVDQL3G7x0eTihy+DjK0tUkBEmSbFeKRX3n5ptH9xQKyn3t7f5Cnle/dnf/UFs0kbA4DyLIGFLAT/pBddWOzs7iYqrHz51dLcuSEJEQ1Xsiifi1gef5kVhcdl2nd+fmm0cLn2HyAAD3tbf7hUJB2bn55lHXdXojsbgceJ4fScSvRVTvQUSyLGvRhNLnJkDXdfFYf7+GCLf7rkuMMdUulyYYdx81iNjBgwc/c+Y+ePAgN4gY4+6jdrk0wRhTfdclRLj9sf5+Tdd1sSQIqKk1EU14KiC2OdUqRmIxxj1/cNumTR/rlnVRWTuXywndsti2TZs+5p4/GInFmFOtIiC2RROeiohitrw2DIPliWQjn5drMhovJQFIRGjk8/JTlqUZhsEwaOmMRGMMEWwuRECIry9SgkVCfJ0LESCCHYnGGAYtnXPfPZfLiTRikEung5pWIJNoQdvkM3WDpklSNoscEQEAgtoPntzQeV1TS0tYcA7hSAQqzuQIANDY2NhFJ6ravUSKPxKORGTiQm5qaYWTH1Wuq+UeJCKGiKL38EhHc+qqLWfGTr8T0kJ/t98ZfSuL6C+kp1gQAXUBks0iNwyD3Xjnnc1jH53cHGtqjkwVJywQUChOTe5zbdsn4jL3aAoA4Pjx4xdNQP1e7tFUpTjd61XdoDQ9JYGAQj33WDNaQgBSmxYKbdc0DZAhKN+4/u391qu/fvn3v/sT4sw7n2srXjBM63V3x44dSseWrXcA4U+JxFckSUo2p1bCqY8/uH/r+rVPXI5W+1P9kR/ZHosn95aK0zYQyWoopKqaBk7Ffm1ievyWX3R3j59LSssX6uoQMahre0mWV/MgAM/1wAewi1OTMnFRNQyD6frdKsB7QW11+GLVaSLC/5Y9HSyrR8xdTWLoEcC0qqpJRdWgUpwmz3G8WDJ5UytLDf7mwIFN2e7u8fki4ZwEGPm8jIi8d8j6iRoOPSjJcqtdLrsIoETjceZ7fkQLhaBcLqq5XE7ouh4spkKbY5fN+9z6eHal9EKEJQ+4rreRc9GtaNqdyJhWmppyY4lkW3OydWj3sWNdpwYHx+fmBDxvaB2yMitSK82pMxPAg8CLxuOqU61yRVVf8qqVA4lE07vT0xPvb+/sPPVFGRgLwVMjI6u5kJ4OR8I3lKeLTrKlJVSePHPo3o3rO+duBZwv7AGA9h8+ulrW1AFBosX3PBFPJlXPcf8KGDy0paNjdKlZb0SEfQAsZVmYTqeDPQcOtKorWg/JsrLarVbdUDisOW5lwzZdz88m4X90QF9fHyIiceJPaKHQSt91RSweV51Kxdyy5qZbt3R0jJpEkmma0nx+32WztxEpi8jT6XRQKBSU+7q7xz3P/zECVBARARGEDwYAQCaToXMaGgAA+ywr/eyrb4h9h484f/xHgZ48/MpITQAx0yQJlgEKhYICALBnMP/082+MUu+hI+6zr75B+48c2TB7rvMqQQrgl0xiCASMiAKBwS4AIMuyWDaLfDkQcOLECUFEyFT8MxEBAJCiacAFfgsAIJVK4VwCMJPJiGcGBqKSJF3nuy6poZDi2va/tqfTlmEY7FJk+UuFTCYjAAB8STrq2PZ7kiyrnusACLqtpiTFWQSYpskQkaqKcr2iaV/3fd9XVA2IwQu12s5gGQERqaenB3euXTvJufhEURQEIkCC8PmboZqdXXsIMMCTsIxRc6nV+pxgzqkUgyscuVxOEJFXa+AACNTzK8GZg4h6bQUBdPVyXfmenh760oYN18ggf9X3PKFoGgPED+eNgGw2K4gIw77/ju+67yqKovieCyjgjtlJY7lA13WGiCQF2BmKRlJBwD1VDQEw8bfZOW32FqC+vj72o66uCuf8fUXT0HMcX4tEvtmbz+u5XE7k83l5uRAQj8dxJqApIzgnhig7dtlnDF6vt9PnzAEow8OCCwIEgYgyI/khAEBd18VyEEL9/f1ae3u7v3fwUDaaiN1SrZS9SDwmu4774tb16/9pmqZUP288a0Wz2Sw3TVPK6np+77B1LNG0Yk1xatKLJRJr/3Dk2AuI+H0AAJNIgr6+JTXp45kMgWWxnplW3N09ZLVp4fDjnusSImO+53MmK7+qnUHAFdcMfSqATFP67tVfzgrij8uK0urattvUmtKmJsae3L5R33bBbnDB7bDrHCBO7zKGGDBxWRMkCxBBAYAAvicr6ne0cOjbjm1DEPhuckWzVi4W+z4g/wer5jmZwvMZIrl0mvcOWfer4dCDsqJ8aohE4nEmuAAuOOASWXkCAEVRIPB9cKpVDxmTmpqbpdL0tLl1fccdhmFgT08PzfUscAGWmJhribmOAwDgLT35CwjAlHAsCoHvB4HnP3OvvmYbAc12lxbHFFU1LckkCYAI4DLHAQEBYwzsUhkIYQoIXmYYPHz3unVvE9GMrDuHW7WgN59tJtZt8dMfnrpFUiWF++KyC2oComgkgXaldCKRiBSy7e3T9Z5/UT+qWC5miEHEjJlqduFtczFbjYigx7IkfYlN/FzfHzTQQAMNNNBAAw000EADDTTQQANn4T9ZkbR++LpE9gAAAABJRU5ErkJggg==","rain":"data:image/png;base64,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","snow":"data:image/png;base64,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","unknown":"data:image/png;base64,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"};
function weatherIcon_(summary) {
  if (!summary) return DASHBOARD_WEATHER_ICONS.unknown;
  for (const [keyword, icon] of [["雪", "snow"], ["雨", "rain"],
      ["曇", "cloud"]]) {
    if (summary.includes(keyword)) return DASHBOARD_WEATHER_ICONS[icon];
  }
  return DASHBOARD_WEATHER_ICONS.sun;
}
