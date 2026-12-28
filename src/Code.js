// statusboard-gas: aggregator API for the StatusBoard widget.
// Design: freddiefujiwara/statusboard DESIGN.md.
//
// The widget makes one GET with a dedicated token. This script calls
// each source GAS through its /exec API (never another GAS's
// spreadsheet), caches the aggregate for 2 minutes, and returns
// failed/unconfigured sections as null.
//
// Script properties (values are never committed to this repository):
//   STATUSBOARD_TOKEN   token the widget presents
//   URLFETCH_STATS_TOKEN dedicated token for action=urlfetch_stats
//                        only (the widget token cannot read the
//                        aggregate; unset means stats fail closed)
//   <SECTION>_GAS_URL   /exec URL of the source GAS, e.g. TASKS_GAS_URL
//   <SECTION>_GAS_TOKEN read-only token for that source, if it needs one
// A section whose URL property is unset is returned as null, so
// sources can be wired up one at a time.
//
// The web board (/smartboard/) signs in instead of embedding the
// token: Google sign-in or a one-month magic link (see auth.js),
// and only a live session is handed STATUSBOARD_TOKEN
// (action=smartboard_token). Extra properties for that:
//   AVAILABLE_GMAILS, GOOGLE_OAUTH_CLIENT_ID, and the managed
//   SMARTBOARD_OWNER_SESSIONS / SMARTBOARD_SHARE_SESSIONS /
//   GOOGLE_JWKS_JSON (cached Google signing keys for the local
//   JWT verification below; do not set it by hand).

// Upstream action per section. Most sources still need a dedicated
// read-only summary action (see README "次に必要な作業"); the action
// name is fixed here so each source GAS can implement against it.
// tasks-gas (action=list) already exists, and social-gas provides
// statusboard_summary with the flat summary shape the normalizer in
// aggregate.js expects (the older sns_counts response is nested and
// would normalize to null).
var SOURCE_ACTIONS = {
  weather: "rss",
  events: "statusboard_summary",
  health: "statusboard_summary",
  asset: "dashboard_rss",
  tasks: "list",
  reader: "statusboard_summary",
  gmail: "statusboard_summary",
  social: "statusboard_summary",
  ai: "statusboard_summary",
  alarm: "statusboard_summary",
};

// --- Google ID token (JWT) local verification ---
// Google recommends verifying ID tokens locally with its published
// keys instead of calling tokeninfo on every sign-in (tokeninfo is
// a debugging aid). Doing so also keeps sign-in working while the
// account-wide UrlFetch quota is exhausted: the keys come from the
// GOOGLE_JWKS_JSON script property (about 1 KB), then from the
// embedded snapshot below, and UrlFetch is spent only when a token
// arrives with an unknown kid (key rotation), in which case the
// fresh JWKS is fetched once through the metered wrapper and saved
// back to the property. If that fetch fails, verification fails
// closed; there is no tokeninfo fallback.
var GOOGLE_JWKS_URL_ = "https://www.googleapis.com/oauth2/v3/certs";
// Public keys only (fetched 2026-12-28 JST), so a fresh deploy can
// verify sign-ins before GOOGLE_JWKS_JSON is seeded and even while
// UrlFetch is exhausted. Rotation is handled by the fetch above.
var EMBEDDED_GOOGLE_JWKS_ = {
  keys: [
    {
      kid: "943a3a5d7d919625a454e489b75c29adab57acba",
      kty: "RSA",
      alg: "RS256",
      use: "sig",
      e: "AQAB",
      n: "pIpnzA2ezyEERJSxiqpLBmMeIqATH-V6iuBtKIibXEyYovujrx8niqTeO6RIyXT6uDUUv0V2kJ8V_iWYFxzXY1BqK9IfcAmjg0XUDoyTVkoyLsF0gj299LH-zw5vCvy8jmamFIZKAbKcQ5hpHvSittM1vl-6vVL-i2GxyGbMA9aY6Hq15NylS1t7ELTYfQimlnvxcb7_DM0cuS5U1SfbCZMCpKhh0nrSlYds240oxpCJOV2rBahs_Ea5c7tezS1nwVC9W_E-bR9TF6BHkC_fv-E8DcWfkI_6geaJzBhINNxBfjx-w1-WUp2Jz3YYFWEfeQjxMqu-Fg6cGxwk7V16uQ",
    },
    {
      kid: "9e7b714e8bfb4ef03bac2570eb322bfb7d686ee9",
      kty: "RSA",
      alg: "RS256",
      use: "sig",
      e: "AQAB",
      n: "7O_xgke58DhpSDJRmIMm-u4fcgxyybcqhkKLHesjVvRuhcxYWFUDkb4elTCgEZGH35JXHK0BDZzA1IDuNdum6wnHFC9emCtE0j781ZPVdpK40qBB_tCk05iJrBaeL92Ep4AznwgCUI0ETQkZHnRcHDn2u-XDlABu1a9nfi3ZNL-JYZEBioielRWvIST64Q7EADp8VglvLQTTNcIYXYSoySBlI4YLipMwJYlw49Skac2IunodvJB6z8Z8VcZKvM87uC00CZMfi6ZuIN7Qjval66BIgamM4sJ6W6aUHDFfCiDOuEQtsXo5ItWg70fItLeTpss1_pJdxkM0nzfx6ccmQQ",
    },
  ],
};

function base64UrlDecode_(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  if (text.length % 4 === 1) return null;
  var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  var bytes = [];
  var buffer = 0;
  var bits = 0;
  for (var i = 0; i < text.length; i++) {
    buffer = (buffer << 6) | alphabet.indexOf(text[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

function decodeJwtJson_(part) {
  var bytes = base64UrlDecode_(part);
  if (!bytes) return null;
  try {
    var escaped = bytes.map(function (byte) {
      return "%" + ("0" + byte.toString(16)).slice(-2);
    }).join("");
    var parsed = JSON.parse(decodeURIComponent(escaped));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err) {
    return null;
  }
}

function parseJwks_(raw) {
  var parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      return [];
    }
  }
  var keys = parsed && Array.isArray(parsed.keys) ? parsed.keys : [];
  return keys.filter(function (key) {
    return key
      && key.kty === "RSA"
      && (key.use === undefined || key.use === "sig")
      && (key.alg === undefined || key.alg === "RS256")
      && typeof key.kid === "string" && key.kid
      && typeof key.n === "string" && key.n
      && typeof key.e === "string" && key.e;
  });
}

function findJwk_(keys, kid) {
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].kid === kid) return keys[i];
  }
  return null;
}

function googleSigningKey_(kid, props) {
  var stored = findJwk_(parseJwks_(props.getProperty("GOOGLE_JWKS_JSON")), kid);
  if (stored) return stored;
  var embedded = findJwk_(parseJwks_(EMBEDDED_GOOGLE_JWKS_), kid);
  if (embedded) return embedded;
  // Unknown kid: the keys have rotated. Fetch the current JWKS
  // once (the only UrlFetch this verification ever spends) and
  // cache it in the script property for later sign-ins.
  try {
    var res = meteredUrlFetch_(GOOGLE_JWKS_URL_, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    var text = res.getContentText();
    var keys = parseJwks_(text);
    if (!keys.length) return null;
    props.setProperty("GOOGLE_JWKS_JSON", text);
    return findJwk_(keys, kid);
  } catch (err) {
    return null;
  }
}

function bytesToBigInt_(bytes) {
  var value = BigInt(0);
  for (var i = 0; i < bytes.length; i++) {
    value = value * BigInt(256) + BigInt(bytes[i]);
  }
  return value;
}

function bigIntToBytes_(value, length) {
  var bytes = new Array(length).fill(0);
  var rest = value;
  for (var i = length - 1; i >= 0 && rest > BigInt(0); i--) {
    bytes[i] = Number(rest % BigInt(256));
    rest /= BigInt(256);
  }
  return rest === BigInt(0) ? bytes : null;
}

function modPow_(base, exponent, modulus) {
  var result = BigInt(1);
  var factor = base % modulus;
  var exp = exponent;
  while (exp > BigInt(0)) {
    if (exp % BigInt(2) === BigInt(1)) result = (result * factor) % modulus;
    exp /= BigInt(2);
    if (exp > BigInt(0)) factor = (factor * factor) % modulus;
  }
  return result;
}

// RS256 = RSASSA-PKCS1-v1_5 with SHA-256. The expected encoded
// message is built in full and compared byte for byte, so padding
// tricks have nowhere to hide.
var SHA256_DIGEST_INFO_PREFIX_ = [
  0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01,
  0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20,
];

function verifyRs256_(signingInput, signature, key) {
  var modulusBytes = base64UrlDecode_(key.n);
  var exponentBytes = base64UrlDecode_(key.e);
  if (!modulusBytes || !exponentBytes) return false;
  if (signature.length !== modulusBytes.length) return false;
  var modulus = bytesToBigInt_(modulusBytes);
  var exponent = bytesToBigInt_(exponentBytes);
  var signatureValue = bytesToBigInt_(signature);
  if (modulus <= BigInt(0) || exponent <= BigInt(0) || signatureValue >= modulus) {
    return false;
  }
  var encoded = bigIntToBytes_(
    modPow_(signatureValue, exponent, modulus),
    modulusBytes.length
  );
  if (!encoded) return false;
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    signingInput,
    Utilities.Charset.UTF_8
  ).map(function (byte) { return byte & 0xff; });
  var tail = SHA256_DIGEST_INFO_PREFIX_.concat(digest);
  var paddingLength = modulusBytes.length - tail.length - 3;
  if (paddingLength < 8) return false;
  var expected = [0x00, 0x01]
    .concat(new Array(paddingLength).fill(0xff))
    .concat([0x00], tail);
  var diff = 0;
  for (var i = 0; i < expected.length; i++) diff |= encoded[i] ^ expected[i];
  return diff === 0;
}

// Throws on any verification failure; returns the allowed email.
// Claim checks (iss / aud / exp / nbf / iat / email_verified /
// allowlist) live in smartboardCheckIdTokenPayload (auth.js) and
// run before the signature check, so a token with bad claims
// never spends the unknown-kid JWKS fetch.
function smartboardVerifyIdToken_(idToken, props) {
  if (!idToken) throw new Error("missing id token");
  var parts = String(idToken).split(".");
  var header = parts.length === 3 ? decodeJwtJson_(parts[0]) : null;
  var payload = parts.length === 3 ? decodeJwtJson_(parts[1]) : null;
  var signature = parts.length === 3 ? base64UrlDecode_(parts[2]) : null;
  if (!header || !payload || !signature || !signature.length ||
      header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new Error("token verification failed");
  }
  var email = smartboardCheckIdTokenPayload(
    payload,
    props.getProperty("GOOGLE_OAUTH_CLIENT_ID"),
    String(props.getProperty("AVAILABLE_GMAILS") || "").split(","),
    Math.floor(Date.now() / 1000)
  );
  var key = googleSigningKey_(header.kid, props);
  if (!key || !verifyRs256_(parts[0] + "." + parts[1], signature, key)) {
    throw new Error("token verification failed");
  }
  return email;
}

function smartboardAuth(props) {
  return createSmartboardAuth({
    store: {
      get: function (key) { return props.getProperty(key); },
      set: function (key, value) { props.setProperty(key, value); },
    },
    hash: function (token) {
      return Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256, String(token)
      ).map(function (byte) {
        return (((byte % 256) + 256) % 256).toString(16).padStart(2, "0");
      }).join("");
    },
    newToken: function () {
      return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
    },
    now: function () { return new Date(); },
    statusboardToken: function () {
      return props.getProperty("STATUSBOARD_TOKEN");
    },
    verifyIdToken: function (idToken) {
      return smartboardVerifyIdToken_(idToken, props);
    },
  });
}

// Sign-in actions run under the script lock: sessions live in
// script properties, so read-modify-write must not race.
function handleSmartboardAction(params, props) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var auth = smartboardAuth(props);
    if (params.action === "exchange_session") {
      return auth.exchangeSession(params.id_token);
    }
    if (params.action === "issue_share" || params.action === "revoke_share") {
      return auth.manageShare(params.action, params.session_token);
    }
    if (params.action === "revoke_session") {
      return auth.revokeSession(params.session_token);
    }
    return auth.deliverToken(params.session_token, params.share_token);
  } finally {
    lock.releaseLock();
  }
}

var SMARTBOARD_ACTIONS = [
  "exchange_session",
  "issue_share",
  "revoke_share",
  "revoke_session",
  "smartboard_token",
];

function doGet(e) {
  try {
  var props = PropertiesService.getScriptProperties();
  var params = (e && e.parameter) || {};
  if (SMARTBOARD_ACTIONS.indexOf(params.action) !== -1) {
    return jsonResponse(handleSmartboardAction(params, props));
  }
  var provided = params.token;
  // The UrlFetch aggregate requires its own dedicated token; the
  // widget's STATUSBOARD_TOKEN does not unlock it, and while
  // URLFETCH_STATS_TOKEN is unset the readout fails closed.
  if (params.action === "urlfetch_stats") {
    if (!tokenMatches(provided, props.getProperty("URLFETCH_STATS_TOKEN"))) {
      return jsonResponse({ ok: false });
    }
    return jsonResponse(getUrlFetchStats_());
  }
  if (!tokenMatches(provided, props.getProperty("STATUSBOARD_TOKEN"))) {
    return jsonResponse({ ok: false });
  }

  var cache = CacheService.getScriptCache();
  var body = getCachedOrBuild(
    {
      get: function (key) {
        return cache.get(key);
      },
      put: function (key, value, ttl) {
        cache.put(key, value, ttl);
      },
    },
    function () {
      var now = new Date();
      return buildResponse(fetchSections(props), {
        nowIso: tokyoIso(now),
        today: tokyoDate(now),
      });
    }
  );
  return jsonResponse(body);
  } finally {
    flushUrlFetchCountAtExit_();
  }
}

// Fetch every configured source in parallel. Returns a map of
// section name -> parsed JSON, with null for unconfigured sources
// and for any fetch/parse failure (partial failure is expected).
function fetchSections(props) {
  var results = {};
  var requests = [];
  var names = [];

  SECTIONS.forEach(function (name) {
    results[name] = null;
    var url = props.getProperty(name.toUpperCase() + "_GAS_URL");
    if (!url) return;
    var token = props.getProperty(name.toUpperCase() + "_GAS_TOKEN");
    var separator = url.indexOf("?") === -1 ? "?" : "&";
    var fullUrl =
      url +
      separator +
      "action=" +
      encodeURIComponent(SOURCE_ACTIONS[name]) +
      (token ? "&token=" + encodeURIComponent(token) : "");
    requests.push({ url: fullUrl, muteHttpExceptions: true });
    names.push(name);
  });

  if (requests.length === 0) return results;

  var responses;
  try {
    responses = meteredUrlFetchAll_(requests);
  } catch (err) {
    // Keep the cause next to the all-null sections (sanitized: no
    // URLs or tokens) and in the script log, so a fetchAll-level
    // failure such as the daily UrlFetch quota can be told apart
    // from every source being down.
    results.fetchError = sanitizeFetchError(err);
    try {
      Logger.log("fetchAll failed: " + results.fetchError);
    } catch (logErr) { /* logging is best-effort */ }
    return results;
  }
  responses.forEach(function (response, i) {
    try {
      if (response.getResponseCode() !== 200) return;
      var text = response.getContentText();
      if (names[i] === "weather") {
        results[names[i]] = weatherFromRss(text, tokyoDate(new Date()));
      } else if (names[i] === "asset") {
        results[names[i]] = assetFromRss(text);
      } else {
        results[names[i]] = JSON.parse(text);
      }
    } catch (err) {
      results[names[i]] = null;
    }
  });
  return results;
}

// --- UrlFetch usage meter -------------------------------------------
// Counts UrlFetchApp.fetch / fetchAll calls per Pacific-time day in
// script properties (urlfetch_count_YYYY-MM-DD, last 14 days kept;
// fetchAll counts once per request), so daily quota consumption can
// be read back via action=urlfetch_stats (behind the dedicated
// URLFETCH_STATS_TOKEN in doGet; the widget token cannot read it and
// there is no unauthenticated stats response).
// Counts accumulate in execution memory (pending) and are flushed to
// script properties only when pending reaches 50, when a fetch
// happens at least 10 seconds after the first pending count AND at
// least 20 are pending, before the stats are read (regardless of
// the pending count), or at doGet exit only when at least 20 are
// pending (flushUrlFetchCountAtExit_ in a finally). One flush is one
// getProperty + one setProperty for the day key, plus pruning of day
// keys older than 14 days, under the script lock so concurrent
// executions cannot overwrite each other's increment; if the lock
// cannot be taken quickly the pending counts are discarded instead
// of blocking. Best-effort undercounting is accepted by design: an
// execution that fetched fewer than 20 times writes nothing at exit
// (its counts are discarded, so small executions cause no
// Properties read/write at all), and lock contention discards
// counts too. The meter reports a lower bound, never an exact
// total. Any metering failure is swallowed and never blocks the
// real request, and metering itself uses no UrlFetch.
var urlFetchPending_ = 0;
var urlFetchPendingSince_ = 0;
var urlFetchPendingDate_ = "";

function urlFetchPacificDate_(date) {
  date = date || new Date();
  try {
    if (typeof Utilities !== "undefined" && Utilities
      && typeof Utilities.formatDate === "function") {
      return Utilities.formatDate(date, "America/Los_Angeles", "yyyy-MM-dd");
    }
  } catch (err) { /* fall through to Intl */ }
  var parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  var part = function (type) {
    return parts.filter(function (p) { return p.type === type; })[0].value;
  };
  return part("year") + "-" + part("month") + "-" + part("day");
}

function discardUrlFetchPending_() {
  urlFetchPending_ = 0;
  urlFetchPendingSince_ = 0;
  urlFetchPendingDate_ = "";
}

function flushUrlFetchCount_() {
  var lock = null;
  var locked = false;
  try {
    if (!urlFetchPending_) return;
    // Serialize the get+set below across concurrent executions so
    // increments cannot overwrite each other. Short tryLock only:
    // metering must not block the real work, so on contention the
    // pending counts are discarded (best-effort undercount). Where
    // LockService is unavailable (unit tests), flush unlocked.
    try {
      if (typeof LockService !== "undefined" && LockService
          && typeof LockService.getScriptLock === "function") {
        lock = LockService.getScriptLock();
        if (lock && typeof lock.tryLock === "function") {
          if (!lock.tryLock(1000)) {
            discardUrlFetchPending_();
            return;
          }
          locked = true;
        }
      }
    } catch (err) { lock = null; locked = false; }
    try {
      var n = urlFetchPending_;
      var date = urlFetchPendingDate_;
      discardUrlFetchPending_();
      var props = PropertiesService.getScriptProperties();
      var key = "urlfetch_count_" + date;
      var current = parseInt(props.getProperty(key), 10);
      props.setProperty(key, String((isFinite(current) && current > 0 ? current : 0) + n));
      try {
        if (typeof props.getProperties === "function"
          && typeof props.deleteProperty === "function") {
          var cutoffDate = new Date(date + "T00:00:00Z");
          cutoffDate.setUTCDate(cutoffDate.getUTCDate() - 13);
          var cutoff = cutoffDate.toISOString().slice(0, 10);
          Object.keys(props.getProperties() || {}).forEach(function (k) {
            var m = /^urlfetch_count_(\d{4}-\d{2}-\d{2})$/.exec(k);
            if (m && m[1] < cutoff) props.deleteProperty(k);
          });
        }
      } catch (err) { /* cleanup is best-effort */ }
    } finally {
      if (locked && lock && typeof lock.releaseLock === "function") {
        try { lock.releaseLock(); } catch (err) { /* ignore */ }
      }
    }
  } catch (err) { /* metering must never block the real request */ }
}

// Entry-point exit flush: only 20+ pending counts are worth a
// Properties read/write. Fewer are discarded, so an execution that
// fetched once (or a handful of times) touches Properties not at
// all for metering. Best-effort undercount by design (see above);
// urlfetch_stats still flushes regardless of the count.
// Flush minimum is 1 (2026-12-28): with a minimum of 20, small
// executions dropped their counts, so recorded totals could not
// explain account-wide UrlFetch quota exhaustion (ai-gas #64).
function flushUrlFetchCountAtExit_() {
  try {
    if (urlFetchPending_ < 1) {
      discardUrlFetchPending_();
      return;
    }
  } catch (err) { /* fall through to the flush below */ }
  flushUrlFetchCount_();
}

function recordUrlFetch_(count) {
  try {
    var n = Math.floor(Number(count == null ? 1 : count));
    if (!isFinite(n) || n <= 0) return;
    var now = Date.now();
    var today = urlFetchPacificDate_();
    if (urlFetchPending_ > 0 && urlFetchPendingDate_ !== today) {
      // Day rollover: flush a worthwhile batch, discard a small one
      // rather than paying a Properties write for it.
      flushUrlFetchCountAtExit_();
    }
    if (urlFetchPending_ === 0) {
      urlFetchPendingSince_ = now;
      urlFetchPendingDate_ = today;
    }
    urlFetchPending_ += n;
    if (urlFetchPending_ >= 50
        || (urlFetchPending_ >= 1 && now - urlFetchPendingSince_ >= 10000)) {
      flushUrlFetchCount_();
    }
  } catch (err) { /* metering must never block the real request */ }
}

function getUrlFetchStats_() {
  flushUrlFetchCount_();
  var counts = {};
  try {
    var all = PropertiesService.getScriptProperties().getProperties() || {};
    Object.keys(all).sort().forEach(function (k) {
      var m = /^urlfetch_count_(\d{4}-\d{2}-\d{2})$/.exec(k);
      if (!m) return;
      var n = parseInt(all[k], 10);
      if (isFinite(n)) counts[m[1]] = n;
    });
  } catch (err) { /* return whatever was collected */ }
  return { ok: true, counts: counts };
}

function meteredUrlFetch_(url, options) {
  recordUrlFetch_(1);
  return options === undefined
    ? UrlFetchApp.fetch(url)
    : UrlFetchApp.fetch(url, options);
}

function meteredUrlFetchAll_(requests) {
  recordUrlFetch_(Array.isArray(requests) ? requests.length : 0);
  return UrlFetchApp.fetchAll(requests);
}

// Smartboard sign-in verifies the Google ID token locally, so a
// known-kid exchange_session spends no UrlFetch at all. The only
// fetch it can spend is the unknown-kid JWKS refresh, which
// meteredUrlFetch_ already counts; no entry-point counting here.

function jsonResponse(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(
    ContentService.MimeType.JSON
  );
}

// Node (vitest) only; Apps Script has no module object and ignores this.
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SOURCE_ACTIONS: SOURCE_ACTIONS,
    doGet: doGet,
    fetchSections: fetchSections,
    recordUrlFetch_: recordUrlFetch_,
    flushUrlFetchCount_: flushUrlFetchCount_,
    flushUrlFetchCountAtExit_: flushUrlFetchCountAtExit_,
    getUrlFetchStats_: getUrlFetchStats_,
    meteredUrlFetch_: meteredUrlFetch_,
    meteredUrlFetchAll_: meteredUrlFetchAll_,
    smartboardVerifyIdToken_: smartboardVerifyIdToken_,
  };
}
