import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {validateBoard} from 'board-json';
import {createRequire} from 'node:module';

// The real client validator, from the faceboard-widget repo at a
// pinned commit (devDependency). The mirrored validator below
// stays as the stricter server-side contract (complete palette,
// gridLines always boolean, ...), but every shipped feed must
// also pass the client's own validFeed, so client rule changes
// cannot drift away from this suite unnoticed. Bump the pin
// deliberately when the client protocol changes.
const {validFeed} = createRequire(import.meta.url)(
  'faceboard-widget/scriptable/FaceboardWidget.js');

// Feed contract tests: every delivery this GAS can produce (public
// sample, private normal / sleeping / morning-graph patterns,
// fallbacks, dashboard without sources) must satisfy the shape the
// faceboard-widget client and its simulator accept. The validator
// below mirrors the client rules and adds stricter server-side
// requirements: one invalid item rejects the whole feed on the
// client, so the server must never ship one.
// All fixtures are dummy data.

const code = readFileSync(new URL('../src/Code.js', import.meta.url), 'utf8');
const path = fileURLToPath(new URL('../src/Code.js', import.meta.url));
const copy = x => JSON.parse(JSON.stringify(x));

const HEX = /^#[0-9a-f]{6}$/i;
const DANGEROUS = /^(javascript|data|file|vbscript|blob):/i;
function assertTapUrl(url, where) {
  assert.equal(typeof url, 'string', where);
  assert.ok(url.length > 0, where);
  assert.ok(!DANGEROUS.test(url), where + ' dangerous scheme: ' + url);
  if (url.startsWith('shortcuts://')) {
    assert.match(url, /^shortcuts:\/\/run-shortcut\?name=.+/, where);
  } else if (url.startsWith('prefs:')) {
    assert.equal(url, 'prefs:root', where + ' deep Settings link');
  } else if (url.includes('://')) {
    const scheme = url.slice(0, url.indexOf('://'));
    assert.match(scheme, /^[a-z][a-z0-9+.-]*$/i, where);
    if (scheme === 'http') assert.fail(where + ' plain http: ' + url);
  } else {
    assert.fail(where + ' not a URL: ' + url);
  }
}
function assertFeedContract(feed, label = 'feed') {
  assert.equal(validFeed(copy(feed)), true,
    label + ' rejected by the real client validFeed');
  assert.equal(JSON.stringify(copy(feed)), JSON.stringify(feed),
    label + ' JSON round-trip');
  assert.equal(feed.version, 1, label);
  for (const key of ['board', 'boardUrl', 'launchers', 'mode', 'columns', '_legacy'])
    assert.equal(key in feed, false, label + ' legacy key ' + key);
  if (feed.theme !== undefined)
    assert.ok(['system', 'light', 'dark', 'muted'].includes(feed.theme),
      label + ' theme ' + feed.theme);
  if (feed.direction !== undefined)
    assert.ok(['vertical', 'horizontal'].includes(feed.direction), label);
  if (feed.widgetUrl !== undefined) {
    assert.match(feed.widgetUrl, /^https:\/\//, label + ' widgetUrl');
  }
  assert.ok(Array.isArray(feed.slots), label);
  assert.ok(feed.slots.length >= 1 && feed.slots.length <= 8, label + ' slots');
  feed.slots.forEach((slot, i) => {
    const where = label + ' slot ' + i + ' (' + slot.type + ')';
    assert.ok(['board', 'icon-grid', 'text-grid', 'text'].includes(slot.type), where);
    if (slot.weight !== undefined) {
      assert.equal(typeof slot.weight, 'number', where);
      assert.ok(slot.weight > 0 && slot.weight <= 10000, where + ' weight');
    }
    if (slot.type === 'board') {
      assert.equal('gridLines' in slot, false, where);
      validateBoard(slot.board);
      assert.ok(slot.board.objects.length <= 50, where + ' objects');
      assert.equal(new Set(slot.board.objects.map(o => o.id)).size,
        slot.board.objects.length, where + ' unique ids');
      if (slot.url !== undefined) assertTapUrl(slot.url, where + ' url');
      // Every board ships a complete palette: both sides, hex
      // only, within the client limit, covering every board color.
      assert.ok(slot.palette, where + ' palette');
      assert.deepEqual(Object.keys(slot.palette).sort(), ['dark', 'light'], where);
      const colors = [...new Set(slot.board.objects.map(o => o.color)
        .filter(c => typeof c === 'string' && HEX.test(c)))];
      for (const side of ['light', 'dark']) {
        const table = slot.palette[side];
        assert.ok(Object.keys(table).length <= 64, where + ' palette size');
        for (const [from, to] of Object.entries(table)) {
          assert.match(from, HEX, where + ' palette key');
          assert.match(to, HEX, where + ' palette value');
        }
        for (const color of colors)
          assert.ok(Object.keys(table).some(k =>
            k.toLowerCase() === color.toLowerCase()),
            where + ' palette ' + side + ' covers ' + color);
      }
    } else if (slot.type === 'icon-grid' || slot.type === 'text-grid') {
      assert.equal('palette' in slot, false, where);
      assert.equal(typeof slot.gridLines, 'boolean', where + ' gridLines');
      if (slot.columns !== undefined)
        assert.ok(Number.isInteger(slot.columns) &&
          slot.columns >= 1 && slot.columns <= 8, where + ' columns');
      assert.ok(Array.isArray(slot.launchers), where);
      assert.ok(slot.launchers.length >= 1 && slot.launchers.length <= 64, where);
      for (const launcher of slot.launchers) {
        assert.equal(typeof launcher.name, 'string', where);
        assert.ok(launcher.name.length >= 1 && launcher.name.length <= 40,
          where + ' name ' + launcher.name);
        if (slot.type === 'icon-grid')
          assert.match(launcher.icon, /^https:\/\//, where + ' icon');
        assert.ok(['app', 'web', 'shortcut'].includes(launcher.type), where);
        assertTapUrl(launcher.url, where + ' ' + launcher.name);
        if (launcher.type === 'web')
          assert.match(launcher.url, /^https:\/\//, where + ' web url');
        if (launcher.type === 'shortcut')
          assert.match(launcher.url, /^shortcuts:\/\/run-shortcut\?name=.+/, where);
        if (launcher.type === 'app')
          assert.ok(!launcher.url.startsWith('https://'), where + ' app url');
      }
    } else {
      assert.equal('palette' in slot, false, where);
      assert.equal('gridLines' in slot, false, where);
      assert.equal(typeof slot.text, 'string', where);
      assert.ok(slot.text.length <= 200, where + ' text length');
      if (slot.url !== undefined) assertTapUrl(slot.url, where + ' url');
    }
  });
  return feed;
}

const board = (id = 'bg', color = '#17242D') => ({schema: 2, demo: true,
  orientation: 'landscape',
  objects: [{id, type: 'rect', x: 0, y: 0, w: 1200, h: 675, color},
    {id: id + '-msg', type: 'text', x: 48, y: 48, w: 600, h: 44,
     color: '#F2F5F5', text: 'dummy'}]});
const launchers = [
  {name: 'One', type: 'app', url: 'demoapp://', icon: 'https://example.com/1.png'},
  {name: 'Two', type: 'web', url: 'https://example.com/two', icon: 'https://example.com/2.png'},
  {name: 'Three', type: 'shortcut', url: 'shortcuts://run-shortcut?name=Three',
   icon: 'https://example.com/3.png'},
  {name: 'Settings', type: 'app', url: 'prefs:root', icon: 'https://example.com/4.png'}];
const normalFeed = () => ({version: 1, theme: 'muted', direction: 'horizontal',
  widgetUrl: 'https://example.com/widget',
  slots: [{type: 'board', weight: 430, url: 'https://example.com/board', board: board()},
    {type: 'icon-grid', weight: 770, columns: 4, launchers}]});
const graphFeed = () => ({version: 1, theme: 'dark',
  widgetUrl: 'https://example.com/widget',
  board: board('legacy'), boardUrl: 'https://example.com/legacy', launchers,
  slots: [{type: 'board', weight: 600, url: 'prefs:root', board: board('old-a')},
    {type: 'board', weight: 600, url: 'prefs:root', board: board('old-b')}]});

function datePlus(base, days) {
  const d = new Date(Date.parse(base + 'T00:00:00+09:00') + days * 86400000 +
    9 * 3600000);
  return d.toISOString().slice(0, 10);
}
// Dummy health sheet whose "yesterday" is the given date.
function sheetsFor(yesterday) {
  const activity = [['date', 'hour', 'count']];
  for (let h = 0; h < 24; h++) activity.push([yesterday, h, h === 9 ? 20 : 2]);
  const sleep = [['date', 'start', 'end', 'minutes']];
  for (let i = 39; i >= 0; i--)
    sleep.push([datePlus(yesterday, -i), '23:00', '05:00', 300 + (i % 7) * 10]);
  return {
    chat_activity_daily_hours: activity,
    sleep_estimates: sleep,
    home_segments: [['date', 'start', 'end', 'state'],
      [yesterday, 600, 720, 'out']],
    work_segments: [['date', 'start', 'end', 'state'],
      [yesterday, 540, 1020, 'work']]
  };
}

function harness({mockNow} = {}) {
  const state = {props: {WIDGET_FEED_TOKEN: 'dummy-token',
      WIDGET_FEED_FILE_ID: 'dummy-file', HEALTH_SPREADSHEET_ID: 'dummy-sheet'},
    feed: normalFeed(), sheets: sheetsFor('2030-01-01'), fetches: 0, reads: 0};
  const ctx = vm.createContext({
    ...(mockNow === undefined ? {} : {Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [mockNow])); }
      static now() { return mockNow; }
    }}),
    console,
    ContentService: {MimeType: {JSON: 'application/json'},
      createTextOutput(body) { return {setMimeType() { return {body}; }}; }},
    PropertiesService: {getScriptProperties() { return {
      getProperty: k => state.props[k] ?? null}; }},
    DriveApp: {getFileById() {
      state.reads++;
      return {getBlob: () => ({
        getDataAsString: () => JSON.stringify(state.feed)})};
    }},
    SpreadsheetApp: {openById() {
      return {getSheetByName(name) {
        const rows = state.sheets[name];
        return rows
          ? {getDataRange: () => ({getValues: () => rows})}
          : null;
      }};
    }},
    UrlFetchApp: {fetch() { state.fetches++; throw Error('no fetch expected'); },
      fetchAll() { state.fetches++; throw Error('no fetch expected'); }}
  });
  vm.runInContext(code, ctx, {filename: path});
  const get = parameter => JSON.parse(ctx.doGet({parameter}).body);
  return {state, ctx, get};
}
const at = (h, time, feed) => {
  if (feed) h.state.feed = feed;
  return copy(h.ctx.readPrivateFeed('dummy-token', '2030-01-02T' + time + '+09:00'));
};
const kind = feed => feed.slots.map(s => s.type).join('+');

test('public sample satisfies the feed contract, with or without at', () => {
  const h = harness();
  const sample = assertFeedContract(h.get({}), 'sample');
  assert.equal(kind(sample), 'board+icon-grid');
  assert.deepEqual(h.get({action: 'widget'}), sample);
  // at is private-feed only: the static sample ignores it, even a
  // sleeping-hours or malformed value, and reads no Drive file.
  assert.deepEqual(h.get({at: '2030-01-02T23:30:00+09:00'}), sample);
  assert.deepEqual(h.get({at: 'not-a-time'}), sample);
  assert.equal(h.state.reads, 0);
  assert.equal(h.state.fetches, 0);
});

test('every hour of the day maps to its pattern via the time argument', () => {
  const h = harness();
  const expected = hHour => hHour >= 22 || hHour < 4 ? 'board'
    : hHour === 7 ? 'board+board' : 'board+icon-grid';
  for (let hour = 0; hour < 24; hour++) {
    const time = String(hour).padStart(2, '0') + ':30:00';
    const feed = assertFeedContract(at(h, time, normalFeed()), 'hour ' + hour);
    assert.equal(kind(feed), expected(hour), time);
    assert.equal(feed.theme, 'system', time);
    assert.equal('direction' in feed, false, time);
  }
  assert.equal(h.state.fetches, 0);
});

test('boundary seconds and timezone offsets follow Asia/Tokyo', () => {
  const h = harness();
  const cases = [
    ['21:59:59', 'board+icon-grid'], ['22:00:00', 'board'],
    ['03:59:59', 'board'], ['04:00:00', 'board+icon-grid'],
    ['06:59:59', 'board+icon-grid'], ['07:00:00', 'board+board'],
    ['07:59:59', 'board+board'], ['08:00:00', 'board+icon-grid']];
  for (const [time, want] of cases)
    assert.equal(kind(assertFeedContract(at(h, time, normalFeed()), time)),
      want, time);
  // The same instants written in UTC: 13:00Z is 22:00 JST (sleep),
  // 22:00Z is 07:00 JST next day (graphs), 12:59Z is 21:59 (normal).
  const utc = iso => copy(h.ctx.readPrivateFeed('dummy-token', iso));
  h.state.feed = normalFeed();
  assert.equal(kind(utc('2030-01-02T12:59:00Z')), 'board+icon-grid');
  assert.equal(kind(utc('2030-01-02T13:00:00Z')), 'board');
  // 22:00Z is 07:00 JST on Jan 3, so "yesterday" is Jan 2.
  h.state.sheets = sheetsFor('2030-01-02');
  h.state.feed = graphFeed();
  assert.equal(kind(utc('2030-01-02T22:00:00Z')), 'board+board');
});

test('time argument forms: Date, epoch ms, epoch string, ISO; invalid is explicit', () => {
  const h = harness();
  const ms = Date.parse('2030-01-02T23:30:00+09:00');
  for (const value of [new Date(ms), ms, String(ms),
      '2030-01-02T23:30:00+09:00', '2030-01-02T14:30:00Z']) {
    h.state.feed = normalFeed();
    assert.equal(kind(copy(h.ctx.readPrivateFeed('dummy-token', value))), 'board',
      String(value));
  }
  for (const bad of ['not-a-time', '', NaN, Infinity, {}, [], true,
      new Date('invalid')]) {
    assert.deepEqual(copy(h.ctx.readPrivateFeed('dummy-token', bad)),
      {ok: false, error: 'invalid_time'}, String(bad));
  }
  // Authorization is decided before the time is even looked at.
  assert.deepEqual(copy(h.ctx.readPrivateFeed('wrong', 'not-a-time')),
    {ok: false, error: 'unauthorized'});
  assert.deepEqual(h.get({token: 'dummy-token', at: 'not-a-time'}),
    {ok: false, error: 'invalid_time'});
  assert.deepEqual(h.get({token: 'wrong', at: '2030-01-02T23:30:00+09:00'}),
    {ok: false, error: 'unauthorized'});
});

test('omitted time uses the current time; an argument overrides it', () => {
  const h = harness({mockNow: Date.parse('2030-01-02T12:00:00+09:00')});
  assert.equal(kind(copy(h.ctx.readPrivateFeed('dummy-token'))), 'board+icon-grid');
  assert.equal(kind(copy(h.ctx.readPrivateFeed('dummy-token', null))),
    'board+icon-grid');
  assert.equal(kind(h.get({token: 'dummy-token'})), 'board+icon-grid');
  assert.equal(kind(at(h, '23:30:00')), 'board');
  assert.equal(kind(h.get({token: 'dummy-token',
    at: '2030-01-02T07:30:00+09:00'})), 'board+board');
  assert.equal(kind(h.get({action: 'widget', token: 'dummy-token',
    at: '2030-01-02T07:30:00+09:00'})), 'board+board');
});

test('normal pattern contract: widgetUrl, gridLines, tap urls preserved', () => {
  const h = harness();
  const feed = assertFeedContract(at(h, '12:00:00', normalFeed()), 'normal');
  assert.equal(feed.widgetUrl, 'https://example.com/widget');
  assert.equal(feed.slots[0].url, 'https://example.com/board');
  assert.equal(feed.slots[1].gridLines, false);
  assert.deepEqual(feed.slots[1].launchers, launchers);
  // An explicit gridLines:true in the Drive file wins.
  const withLines = normalFeed();
  withLines.slots[1].gridLines = true;
  assert.equal(at(h, '12:00:00', withLines).slots[1].gridLines, true);
  // Text grid, full board, board+text and two boards all ship as-is
  // (plus palette / gridLines completion) in the normal window.
  const shapes = [
    [{type: 'board', board: board()},
     {type: 'text-grid', columns: 2, launchers}],
    [{type: 'board', weight: 1200, board: board()}],
    [{type: 'board', board: board()}, {type: 'text', text: 'hello',
      url: 'https://example.com/text'}],
    [{type: 'board', board: board('a')}, {type: 'board', board: board('b')}]];
  for (const slots of shapes) {
    const shipped = assertFeedContract(
      at(h, '12:00:00', {version: 1, slots}), kind({slots}));
    assert.deepEqual(shipped.slots.map(s => s.type), slots.map(s => s.type));
  }
});

test('sleep pattern contract: one portrait board, no fallback, no fetch', () => {
  const h = harness();
  const feed = assertFeedContract(at(h, '23:30:00', graphFeed()), 'sleep');
  assert.equal(feed.slots.length, 1);
  assert.equal(feed.slots[0].board.orientation, 'portrait');
  assert.equal('widgetUrl' in feed, false);
  assert.equal('url' in feed.slots[0], false);
  assert.equal(h.state.fetches, 0);
});

test('morning graphs contract: yesterday, exact dummy totals, Settings taps', () => {
  const h = harness();
  const feed = assertFeedContract(at(h, '07:30:00', graphFeed()), 'graphs');
  assert.deepEqual(feed.slots.map(s => [s.type, s.weight, s.url]),
    [['board', 600, 'prefs:root'], ['board', 600, 'prefs:root']]);
  assert.equal('widgetUrl' in feed, false);
  const upper = Object.fromEntries(feed.slots[0].board.objects.map(o => [o.id, o]));
  // 23 hours x 2 + 20 at 09:00 = 66, max 09:00.
  assert.match(upper.subtitle.text, /^2030-01-01 .*合計66回 最大9時台20回$/);
  const lower = Object.fromEntries(feed.slots[1].board.objects.map(o => [o.id, o]));
  assert.match(lower.subtitle.text, /^直近30日 2029-12-03〜2030-01-01 最新\d+分/);
  assert.equal(h.state.fetches, 0);
});

test('graph yesterday rolls over month and year boundaries', () => {
  const h = harness();
  h.state.sheets = sheetsFor('2029-12-31');
  h.state.feed = graphFeed();
  const feed = assertFeedContract(
    copy(h.ctx.readPrivateFeed('dummy-token', '2030-01-01T07:30:00+09:00')),
    'new year graphs');
  const upper = Object.fromEntries(feed.slots[0].board.objects.map(o => [o.id, o]));
  assert.match(upper.subtitle.text, /^2029-12-31 /);
});

test('graph fallbacks still satisfy the contract', () => {
  const h = harness();
  delete h.state.props.HEALTH_SPREADSHEET_ID;
  const kept = assertFeedContract(at(h, '07:30:00', graphFeed()), 'kept boards');
  assert.deepEqual(kept.slots.map(s => s.board.objects[0].id), ['old-a', 'old-b']);
  assert.equal('widgetUrl' in kept, false);
  const normal = assertFeedContract(at(h, '07:30:00', normalFeed()),
    'normal fallback');
  assert.equal(kind(normal), 'board+icon-grid');
});

test('dashboard without sources ships 取得待ち and invents no numbers', () => {
  const h = harness();
  const ids = vm.runInContext('DASHBOARD_FIELDS', h.ctx);
  const feed = normalFeed();
  feed.slots[0].board.objects = ids.map(id => ({id,
    type: id === 'weather-icon' ? 'image' : 'text', text: 'previous',
    src: 'data:image/png;base64,abc', x: 30, y: 30, w: 240, h: 30,
    color: '#F2F5F5'}));
  const shipped = assertFeedContract(at(h, '12:00:00', feed), 'dashboard');
  const value = id => shipped.slots[0].board.objects.find(o => o.id === id).text;
  assert.equal(value('date'), '1/2');
  assert.equal(value('updated'), '取得待ち');
  assert.equal(value('agenda-row-0-col-1'), '予定未取得');
  for (const id of ['weather-primary-value', 'health-primary-value',
      'health-secondary-0-value', 'social-primary-value',
      'social-secondary-0-value', 'sns-row-0-col-0'])
    assert.equal(value(id), '—', id);
  assert.equal(h.state.fetches, 0);
});

test('private output never leaks the token, file id or legacy fields', () => {
  const h = harness();
  for (const time of ['12:00:00', '23:30:00', '07:30:00']) {
    const body = JSON.stringify(at(h, time, graphFeed()));
    assert.ok(!body.includes('dummy-token'), time);
    assert.ok(!body.includes('dummy-file'), time);
    assert.ok(!body.includes('dummy-sheet'), time);
    assert.ok(!body.includes('_legacy'), time);
  }
});

test('contract validator rejects feeds the client would reject whole', () => {
  const h = harness();
  const valid = at(h, '12:00:00', normalFeed());
  assertFeedContract(valid, 'valid');
  const mutations = {
    'legacy field': f => { f.board = board(); },
    'bad theme': f => { f.theme = 'sepia'; },
    'http widgetUrl': f => { f.widgetUrl = 'http://example.com/'; },
    'zero weight': f => { f.slots[0].weight = 0; },
    'palette missing a color': f => {
      delete f.slots[0].palette.light['#17242D']; },
    'palette bad hex': f => { f.slots[0].palette.dark['#17242D'] = 'red'; },
    'gridLines not boolean': f => { f.slots[1].gridLines = 'no'; },
    'gridLines on board': f => { f.slots[0].gridLines = false; },
    'columns out of range': f => { f.slots[1].columns = 9; },
    'launcher name too long': f => {
      f.slots[1].launchers[0].name = 'x'.repeat(41); },
    'web launcher not https': f => {
      f.slots[1].launchers[1].url = 'http://example.com/'; },
    'shortcut launcher wrong form': f => {
      f.slots[1].launchers[2].url = 'shortcuts://open'; },
    'dangerous scheme': f => {
      f.slots[1].launchers[0].url = 'javascript:alert(1)'; },
    'deep settings link': f => {
      f.slots[1].launchers[3].url = 'prefs:root=General'; },
    'icon not https': f => {
      f.slots[1].launchers[0].icon = 'http://example.com/1.png'; },
    'too many slots': f => {
      f.slots = Array.from({length: 9}, () => ({type: 'text', text: 'x'})); },
    'text too long': f => {
      f.slots = [{type: 'board', board: board()},
        {type: 'text', text: 'x'.repeat(201)}]; }
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const broken = copy(valid);
    mutate(broken);
    assert.throws(() => assertFeedContract(broken, name), undefined, name);
  }
});

test('client validator dependency is pinned to a full commit', () => {
  const pkg = JSON.parse(readFileSync(
    new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.devDependencies['faceboard-widget'],
    /^https:\/\/codeload\.github\.com\/freddiefujiwara\/faceboard-widget\/tar\.gz\/[0-9a-f]{40}$/);
  assert.equal(typeof validFeed, 'function');
});
