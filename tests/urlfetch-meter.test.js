import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import {
  doGet,
  flushUrlFetchCount_,
  flushUrlFetchCountAtExit_,
  meteredUrlFetch_,
  meteredUrlFetchAll_,
  recordUrlFetch_,
  smartboardVerifyIdToken_,
} from "../src/Code.js";
import {
  createSmartboardAuth,
  smartboardCheckIdTokenPayload,
} from "../src/auth.js";
// In Apps Script aggregate.js / auth.js and Code.js share one global
// scope; in Node, expose the helpers Code.js expects as globals.
import {
  SECTIONS,
  buildResponse,
  getCachedOrBuild,
  sanitizeFetchError,
  tokenMatches,
  tokyoDate,
  tokyoIso,
  weatherFromRss,
  assetFromRss,
} from "../src/aggregate.js";

globalThis.tokenMatches = tokenMatches;
globalThis.SECTIONS = SECTIONS;
globalThis.buildResponse = buildResponse;
globalThis.sanitizeFetchError = sanitizeFetchError;
globalThis.getCachedOrBuild = getCachedOrBuild;
globalThis.tokyoDate = tokyoDate;
globalThis.tokyoIso = tokyoIso;
globalThis.weatherFromRss = weatherFromRss;
globalThis.assetFromRss = assetFromRss;
globalThis.createSmartboardAuth = createSmartboardAuth;
globalThis.smartboardCheckIdTokenPayload = smartboardCheckIdTokenPayload;

// Dummy values only.
let store;
let getProperty;
let setProperty;

beforeEach(() => {
  vi.useFakeTimers();
  // 2026-12-22 05:00 JST = 2026-12-21 12:00 PST (Pacific date differs).
  vi.setSystemTime(new Date("2026-12-22T05:00:00+09:00"));
  store = { STATUSBOARD_TOKEN: "test-token", URLFETCH_STATS_TOKEN: "stats-token" };
  getProperty = vi.fn((k) => (k in store ? store[k] : null));
  setProperty = vi.fn((k, v) => { store[k] = v; });
  globalThis.PropertiesService = {
    getScriptProperties: () => ({
      getProperty,
      setProperty,
      getProperties: () => ({ ...store }),
      deleteProperty: (k) => { delete store[k]; },
    }),
  };
  flushUrlFetchCount_(); // clear any pending left by a previous test
  delete globalThis.Utilities; // exercise the Intl fallback
  globalThis.UrlFetchApp = {
    fetch: vi.fn(() => ({
      getResponseCode: () => 200,
      getContentText: () => "{}",
    })),
    fetchAll: vi.fn((reqs) =>
      reqs.map(() => ({
        getResponseCode: () => 200,
        getContentText: () => "{}",
      }))
    ),
  };
  globalThis.ContentService = {
    MimeType: { JSON: "application/json" },
    createTextOutput: vi.fn((content) => ({
      content,
      setMimeType() { return this; },
    })),
  };
  globalThis.CacheService = {
    getScriptCache: () => ({ get: () => null, put: () => {} }),
  };
  globalThis.LockService = {
    getScriptLock: () => ({
      waitLock: () => {},
      tryLock: () => true,
      releaseLock: () => {},
    }),
  };
});

afterEach(() => {
  flushUrlFetchCount_();
  vi.useRealTimers();
});

describe("UrlFetch meter (pending/flush)", () => {
  it("keeps counts in memory until flush, then writes the Pacific-date key", () => {
    meteredUrlFetch_("https://example.com/", { muteHttpExceptions: true });
    meteredUrlFetch_("https://example.com/");
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    flushUrlFetchCount_();
    expect(store["urlfetch_count_2026-12-21"]).toBe("2");
    expect(globalThis.UrlFetchApp.fetch).toHaveBeenCalledTimes(2);
    // One flush = one getProperty + one setProperty for the day key.
    const dayKey = "urlfetch_count_2026-12-21";
    expect(getProperty.mock.calls.filter(([k]) => k === dayKey)).toHaveLength(1);
    expect(setProperty.mock.calls.filter(([k]) => k === dayKey)).toHaveLength(1);
    // A second flush with nothing pending is a no-op.
    flushUrlFetchCount_();
    expect(setProperty.mock.calls.filter(([k]) => k === dayKey)).toHaveLength(1);
  });

  it("counts fetchAll by the number of requests", () => {
    meteredUrlFetchAll_([
      { url: "https://a.example/" },
      { url: "https://b.example/" },
      { url: "https://c.example/" },
    ]);
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    flushUrlFetchCount_();
    expect(store["urlfetch_count_2026-12-21"]).toBe("3");
  });

  it("flushes automatically when pending reaches 50", () => {
    recordUrlFetch_(49);
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    meteredUrlFetch_("https://example.com/");
    expect(store["urlfetch_count_2026-12-21"]).toBe("50");
  });

  it("flushes after 10+ seconds only once 20 are pending", () => {
    meteredUrlFetch_("https://example.com/");
    vi.setSystemTime(new Date("2026-12-22T05:00:10+09:00"));
    meteredUrlFetch_("https://example.com/");
    // 10 seconds elapsed but only 2 pending: no Properties write.
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    recordUrlFetch_(17); // 19 pending, still below the threshold
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    meteredUrlFetch_("https://example.com/"); // 20 pending and 10+ seconds
    expect(store["urlfetch_count_2026-12-21"]).toBe("20");
  });

  it("discards fewer than 20 pending at exit, flushes 20 or more", () => {
    meteredUrlFetch_("https://example.com/");
    flushUrlFetchCountAtExit_();
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    recordUrlFetch_(20);
    flushUrlFetchCountAtExit_();
    expect(store["urlfetch_count_2026-12-21"]).toBe("20");
  });

  it("flushes under the script lock and releases it", () => {
    const tryLock = vi.fn(() => true);
    const releaseLock = vi.fn();
    globalThis.LockService = {
      getScriptLock: () => ({ waitLock: () => {}, tryLock, releaseLock }),
    };
    recordUrlFetch_(2);
    flushUrlFetchCount_();
    expect(tryLock).toHaveBeenCalledWith(1000);
    expect(store["urlfetch_count_2026-12-21"]).toBe("2");
    expect(releaseLock).toHaveBeenCalledTimes(1);
  });

  it("discards pending without writing when the lock is contended", () => {
    globalThis.LockService = {
      getScriptLock: () => ({
        waitLock: () => {},
        tryLock: () => false,
        releaseLock: vi.fn(),
      }),
    };
    recordUrlFetch_(3);
    flushUrlFetchCount_();
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    // Discarded, not deferred: a later unlocked flush writes nothing.
    delete globalThis.LockService;
    flushUrlFetchCount_();
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
  });

  it("flushes unlocked when LockService is unavailable or throws", () => {
    delete globalThis.LockService;
    recordUrlFetch_(1);
    flushUrlFetchCount_();
    expect(store["urlfetch_count_2026-12-21"]).toBe("1");
    globalThis.LockService = {
      getScriptLock: () => { throw new Error("no lock service"); },
    };
    recordUrlFetch_(1);
    expect(() => flushUrlFetchCount_()).not.toThrow();
    expect(store["urlfetch_count_2026-12-21"]).toBe("2");
  });

  it("prunes keys older than the last 14 days on flush", () => {
    store["urlfetch_count_2026-12-07"] = "5";
    store["urlfetch_count_2026-12-08"] = "6";
    recordUrlFetch_(1);
    flushUrlFetchCount_();
    expect(store["urlfetch_count_2026-12-07"]).toBeUndefined();
    expect(store["urlfetch_count_2026-12-08"]).toBe("6");
    expect(store["urlfetch_count_2026-12-21"]).toBe("1");
  });

  it("never blocks the real request when metering fails", () => {
    globalThis.PropertiesService = {
      getScriptProperties: () => { throw new Error("props down"); },
    };
    expect(() =>
      meteredUrlFetchAll_([{ url: "https://a.example/" }])
    ).not.toThrow();
    expect(globalThis.UrlFetchApp.fetchAll).toHaveBeenCalledTimes(1);
    expect(() => flushUrlFetchCount_()).not.toThrow();
  });

  it("serves action=urlfetch_stats only behind URLFETCH_STATS_TOKEN, flushing first", () => {
    store["urlfetch_count_2026-12-20"] = "4";
    // The widget token must not unlock the aggregate.
    const widget = doGet({
      parameter: { action: "urlfetch_stats", token: "test-token" },
    });
    expect(JSON.parse(widget.content)).toEqual({ ok: false });
    const ng = doGet({
      parameter: { action: "urlfetch_stats", token: "wrong" },
    });
    expect(JSON.parse(ng.content)).toEqual({ ok: false });
    const noToken = doGet({ parameter: { action: "urlfetch_stats" } });
    expect(JSON.parse(noToken.content)).toEqual({ ok: false });
    // Pending counts flush before the readout regardless of count.
    recordUrlFetch_(3);
    const ok = doGet({
      parameter: { action: "urlfetch_stats", token: "stats-token" },
    });
    expect(JSON.parse(ok.content)).toEqual({
      ok: true,
      counts: { "2026-12-20": 4, "2026-12-21": 3 },
    });
    expect(store["urlfetch_count_2026-12-21"]).toBe("3");
  });

  it("fails urlfetch_stats closed while URLFETCH_STATS_TOKEN is unset", () => {
    delete store.URLFETCH_STATS_TOKEN;
    store["urlfetch_count_2026-12-21"] = "7";
    for (const token of ["test-token", "stats-token", "anything"]) {
      const res = doGet({ parameter: { action: "urlfetch_stats", token } });
      expect(JSON.parse(res.content)).toEqual({ ok: false });
    }
  });

  it("discards <20 pending at doGet exit, flushes 20 (aggregate path)", () => {
    store["TASKS_GAS_URL"] = "https://example.com/exec";
    const res = doGet({ parameter: { token: "test-token" } });
    expect(JSON.parse(res.content).ok).toBe(true);
    expect(globalThis.UrlFetchApp.fetchAll).toHaveBeenCalledTimes(1);
    // One fetchAll request pending at exit: discarded, not written.
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
    recordUrlFetch_(19);
    doGet({ parameter: { token: "test-token" } });
    // 19 buffered + 1 aggregate request = 20, flushed at exit.
    expect(store["urlfetch_count_2026-12-21"]).toBe("20");
  });

  it("keeps a sanitized fetchError when fetchAll itself throws", () => {
    store["TASKS_GAS_URL"] = "https://example.com/exec";
    store["TASKS_GAS_TOKEN"] = "dummy-secret";
    globalThis.Logger = { log: vi.fn() };
    globalThis.UrlFetchApp.fetchAll = vi.fn(() => {
      throw new Error(
        "Service invoked too many times for one day: urlfetch. " +
          "https://example.com/exec?action=list&token=dummy-secret"
      );
    });
    const body = JSON.parse(doGet({ parameter: { token: "test-token" } }).content);
    expect(body.ok).toBe(true);
    expect(body.tasks).toBeNull();
    expect(body.fetchError).toBe(
      "Service invoked too many times for one day: urlfetch. [url]"
    );
    expect(body.fetchError).not.toContain("dummy-secret");
    expect(globalThis.Logger.log).toHaveBeenCalledWith(
      "fetchAll failed: " + body.fetchError
    );
    // A normal aggregate carries no fetchError.
    globalThis.UrlFetchApp.fetchAll = vi.fn((reqs) =>
      reqs.map(() => ({
        getResponseCode: () => 200,
        getContentText: () => "{}",
      }))
    );
    const ok = JSON.parse(doGet({ parameter: { token: "test-token" } }).content);
    expect(ok.fetchError).toBeUndefined();
    delete globalThis.Logger;
  });

  // Local JWT verification for exchange_session: mint real RS256
  // tokens with a disposable key and seed its public half as
  // GOOGLE_JWKS_JSON. Dummy data only.
  const jwtKeyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const TEST_JWKS = JSON.stringify({
    keys: [{
      ...jwtKeyPair.publicKey.export({ format: "jwk" }),
      kid: "test-kid-1", alg: "RS256", use: "sig",
    }],
  });
  const mintIdToken = (overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const input = Buffer.from(JSON.stringify(
      { alg: "RS256", typ: "JWT", kid: "test-kid-1" }
    )).toString("base64url") + "." + Buffer.from(JSON.stringify({
      iss: "https://accounts.google.com",
      aud: "dummy-client-id",
      exp: now + 3600,
      iat: now,
      email_verified: "true",
      email: "owner@example.com",
      sub: "subject-1",
      ...overrides,
    })).toString("base64url");
    return input + "." +
      sign("RSA-SHA256", Buffer.from(input), jwtKeyPair.privateKey)
        .toString("base64url");
  };
  const installJwtAuth = () => {
    store.GOOGLE_OAUTH_CLIENT_ID = "dummy-client-id";
    store.AVAILABLE_GMAILS = "owner@example.com";
    store.GOOGLE_JWKS_JSON = TEST_JWKS;
    let uuidCounter = 0;
    globalThis.Utilities = {
      computeDigest: (algo, value) => [
        ...createHash("sha256").update(String(value)).digest(),
      ],
      DigestAlgorithm: { SHA_256: "SHA_256" },
      Charset: { UTF_8: "UTF_8" },
      getUuid: () =>
        "00000000-0000-4000-8000-" + String(++uuidCounter).padStart(12, "0"),
    };
  };
  const propsArg = () => ({
    getProperty: (k) => (k in store ? store[k] : null),
    setProperty: (k, v) => { store[k] = v; },
  });

  it("exchange_session verifies a known-kid ID token locally with no UrlFetch", () => {
    installJwtAuth();
    globalThis.UrlFetchApp.fetch = vi.fn(() => {
      throw new Error("UrlFetch must not be called");
    });
    const res = doGet({
      parameter: { action: "exchange_session", id_token: mintIdToken() },
    });
    const body = JSON.parse(res.content);
    expect(body.session_token).toMatch(/^[0-9a-f]{64}$/);
    expect(body.ttl_seconds).toBe(30 * 24 * 60 * 60);
    expect(globalThis.UrlFetchApp.fetch).not.toHaveBeenCalled();
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();

    // Without an id_token nothing is fetched either, and other
    // smartboard actions do not fetch.
    const missing = doGet({ parameter: { action: "exchange_session" } });
    expect(JSON.parse(missing.content)).toEqual(
      { status: 401, error: "unauthorized" }
    );
    doGet({ parameter: { action: "smartboard_token" } });
    expect(globalThis.UrlFetchApp.fetch).not.toHaveBeenCalled();
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
  });

  it("rejects tampered, wrong-aud, expired, and non-allowlist tokens", () => {
    installJwtAuth();
    globalThis.UrlFetchApp.fetch = vi.fn(() => {
      throw new Error("UrlFetch must not be called");
    });
    const good = mintIdToken();
    const parts = good.split(".");
    const tampered = parts[0] + "." + parts[1] + "." +
      (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
    const now = Math.floor(Date.now() / 1000);
    for (const bad of [
      tampered,
      mintIdToken({ aud: "other-client" }),
      mintIdToken({ exp: now - 3600 }),
      mintIdToken({ email: "someone@example.com" }),
      mintIdToken({ email_verified: "false" }),
      "not-a-jwt",
    ]) {
      expect(() => smartboardVerifyIdToken_(bad, propsArg())).toThrow();
    }
    expect(smartboardVerifyIdToken_(good, propsArg()))
      .toBe("owner@example.com");
    expect(globalThis.UrlFetchApp.fetch).not.toHaveBeenCalled();
  });

  it("fetches and caches the JWKS once for an unknown kid", () => {
    installJwtAuth();
    delete store.GOOGLE_JWKS_JSON;
    globalThis.UrlFetchApp.fetch = vi.fn((url) => {
      expect(String(url)).toBe("https://www.googleapis.com/oauth2/v3/certs");
      return {
        getResponseCode: () => 200,
        getContentText: () => TEST_JWKS,
      };
    });
    const first = doGet({
      parameter: { action: "exchange_session", id_token: mintIdToken() },
    });
    expect(JSON.parse(first.content).session_token).toBeTruthy();
    expect(globalThis.UrlFetchApp.fetch).toHaveBeenCalledTimes(1);
    expect(store.GOOGLE_JWKS_JSON).toBe(TEST_JWKS);
    // The cached keys serve the next sign-in with no more UrlFetch.
    const second = doGet({
      parameter: { action: "exchange_session", id_token: mintIdToken() },
    });
    expect(JSON.parse(second.content).session_token).toBeTruthy();
    expect(globalThis.UrlFetchApp.fetch).toHaveBeenCalledTimes(1);
    // The single metered JWKS fetch stays pending (<20) and is
    // discarded at exit, so no count is written.
    expect(store["urlfetch_count_2026-12-21"]).toBeUndefined();
  });

  it("fails closed when the unknown-kid JWKS fetch fails", () => {
    installJwtAuth();
    delete store.GOOGLE_JWKS_JSON;
    globalThis.UrlFetchApp.fetch = vi.fn(() => {
      throw new Error("network down");
    });
    const res = doGet({
      parameter: { action: "exchange_session", id_token: mintIdToken() },
    });
    expect(JSON.parse(res.content)).toEqual(
      { status: 401, error: "unauthorized" }
    );
    expect(globalThis.UrlFetchApp.fetch).toHaveBeenCalledTimes(1);
    expect(store.GOOGLE_JWKS_JSON).toBeUndefined();
  });
});
