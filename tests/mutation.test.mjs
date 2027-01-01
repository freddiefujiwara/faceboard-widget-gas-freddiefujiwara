import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Mutation tests for src/Code.js: 100% branch coverage only proves
// lines ran, not that assertions are strong. Each mutant below
// breaks one load-bearing rule; the probe that pins the original
// behavior must fail on the mutant. Scope: time-pattern
// boundaries (22:00 / 04:00 / 07:00 / 08:00), the auth
// comparison, the palette 64-entry cap, gridLines hiding, the
// invalid-time rejection, and the feed version check. Mutants
// outside this list are not claimed.

const code = readFileSync(new URL('../src/Code.js', import.meta.url), 'utf8');

function load(source) {
  const state = {feed: {version: 1, slots: [{type: 'board',
    board: {objects: []}}]}};
  const ctx = vm.createContext({
    console,
    PropertiesService: {getScriptProperties: () => ({
      getProperty: k => ({WIDGET_FEED_TOKEN: 'dummy-token',
        WIDGET_FEED_FILE_ID: 'dummy-file'})[k] ?? null})},
    DriveApp: {getFileById: () => ({getBlob: () => ({
      getDataAsString: () => JSON.stringify(state.feed)})})}
  });
  vm.runInContext(source, ctx);
  return {ctx, state};
}

function mutate(from, to) {
  assert.equal(code.split(from).length - 1, 1,
    'mutation target is unique: ' + from);
  const mutant = code.replace(from, to);
  assert.notEqual(mutant, code);
  return mutant;
}

// Each probe asserts the original behavior; it must pass on the
// real code and fail (throw) on the mutant.
const CASES = [
  ['sleep starts at 22:00, not 23:00',
    'minutes >= 22 * 60', 'minutes >= 23 * 60',
    ctx => assert.equal(
      ctx.timePattern_(Date.parse('2030-01-02T22:30:00+09:00')), 'sleep')],
  ['sleep ends at 04:00, not 03:00',
    'minutes < 4 * 60', 'minutes < 3 * 60',
    ctx => assert.equal(
      ctx.timePattern_(Date.parse('2030-01-02T03:30:00+09:00')), 'sleep')],
  ['graphs start at 07:00, not 08:00',
    'minutes >= 7 * 60', 'minutes >= 8 * 60',
    ctx => assert.equal(
      ctx.timePattern_(Date.parse('2030-01-02T07:30:00+09:00')), 'graphs')],
  ['graphs end at 08:00, not 09:00',
    'minutes < 8 * 60', 'minutes < 9 * 60',
    ctx => assert.equal(
      ctx.timePattern_(Date.parse('2030-01-02T08:30:00+09:00')), 'normal')],
  ['wrong token is unauthorized',
    'token !== expected', 'false && token !== expected',
    ctx => assert.deepEqual(
      JSON.parse(JSON.stringify(ctx.readPrivateFeed('wrong'))),
      {ok: false, error: 'unauthorized'})],
  ['palette cap is 64 entries, not 63',
    'Object.keys(palette[side]).length < 64',
    'Object.keys(palette[side]).length < 63',
    ctx => {
      const authored = {};
      for (let i = 0; i < 70; i++)
        authored['#' + i.toString(16).padStart(6, '0')] = '#FFFFFF';
      const slot = {type: 'board', palette: {light: authored},
        board: {objects: [{id: 'bg', color: '#17242D'}]}};
      assert.equal(
        Object.keys(ctx.boardPalette_(slot).light).length, 64);
    }],
  ['gridLines are hidden unless explicitly true',
    'slot.gridLines !== true', 'slot.gridLines === true',
    ctx => {
      const feed = {slots: [{type: 'icon-grid'}, {type: 'text-grid',
        gridLines: true}, {type: 'board'}]};
      ctx.hideGridLines_(feed);
      assert.equal(feed.slots[0].gridLines, false);
      assert.equal(feed.slots[1].gridLines, true);
      assert.equal('gridLines' in feed.slots[2], false);
    }],
  ['invalid time argument is rejected, not silently now',
    'throw new TypeError("now must be a Date, epoch milliseconds or ISO string")',
    'return Date.now()',
    ctx => assert.throws(() => ctx.resolveNow_('not-a-time'),
      /now must be a Date/)],
  ['feed version must be 1',
    'feed.version !== 1', 'feed.version !== 2',
    ctx => assert.equal(ctx.loadDriveFeed_('dummy-file').version, 1)]
];

for (const [name, from, to, probe] of CASES) {
  test('mutation killed: ' + name, () => {
    probe(load(code).ctx); // original behavior holds
    assert.throws(() => probe(load(mutate(from, to)).ctx),
      undefined, 'mutant survived: ' + name);
  });
}
