import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from "node:url";
import { validateBoard } from 'board-json';

test('Apps Script doGet returns a JSON feed with no service or secret access', () => {
  const code = readFileSync(new URL('../src/Code.js', import.meta.url), 'utf8');
  const ctx = vm.createContext({
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(body) {
        return { body, setMimeType(mime) { return { body, mime }; } };
      }
    }
  });
  vm.runInContext(code, ctx, { filename: fileURLToPath(new URL('../src/Code.js', import.meta.url)) });
  const first = ctx.doGet();
  assert.equal(first.mime, 'application/json');
  const feed = JSON.parse(first.body);
  assert.equal(feed.version, 1);
  assert.equal(feed.board.schema, 2);
  assert.equal(feed.board.orientation, 'landscape');
  assert.deepEqual(validateBoard(feed.board).objects.map(x=>x.id), feed.board.objects.map(x=>x.id));
  assert.ok(feed.board.objects.some(x=>x.id==='face'));
  assert.ok(feed.board.objects.every(x=>!x.animation));
  assert.match(feed.boardUrl, /^https:\/\//);
  assert.equal(feed.launchers.length, 16);
  assert.equal(new Set(feed.launchers.map(x=>x.name)).size, 16);
  const shortcutNames = ["Pay","Home control","Self-Dev","Mobility","Photo&Video","Food&health","SNS","Development"];
  assert.deepEqual(feed.launchers.slice(0,8).map(x=>x.name), shortcutNames);
  assert.deepEqual(feed.launchers.slice(0,8).map(x=>x.type), Array(8).fill("shortcut"));
  assert.deepEqual(feed.launchers.slice(0,8).map(x=>x.url), shortcutNames.map(name=>"shortcuts://run-shortcut?name="+encodeURIComponent(name)));
  assert.deepEqual(feed.launchers.slice(8).map(x=>x.name), ["Calendar","Mail","Maps","Weather","Tasks","ChatGPT","Gemini","Claude"]);
  assert.deepEqual([...new Set(feed.launchers.map(x=>x.type))].sort(), ["app","shortcut","web"]);
  for (const i of feed.launchers) {
    assert.deepEqual(Object.keys(i), ['name','icon','type','url']);
    assert.match(i.icon, /^https:\/\/.*\.png$/);
    if(i.type==='web') assert.match(i.url, /^https:\/\//);
    else if(i.type==='app') assert.match(i.url, /^comgooglemaps:\/\//);
    else if(i.type==='shortcut') assert.match(i.url, /^shortcuts:\/\/run-shortcut\?name=.+/);
    else assert.fail('unknown type');
  }
  assert.equal(ctx.doGet().body, first.body);
  assert.equal(ctx.doGet({}).body, first.body);
  assert.equal(ctx.doGet({parameter: {}}).body, first.body);
  assert.equal(ctx.doGet({parameter: {action: "widget"}}).body, first.body);
  assert.deepEqual(JSON.parse(ctx.doGet({parameter: {action:"smartboard_token",token:"dummy"}}).body), {ok:false,error:"unsupported_action"});
  assert.deepEqual(JSON.parse(ctx.doGet({parameter: {action:"urlfetch_stats"}}).body), {ok:false,error:"unsupported_action"});
});
