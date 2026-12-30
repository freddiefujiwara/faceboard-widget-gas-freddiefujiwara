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
  const shortcutNames = ["Pay","Home.control","Self-Dev","Mobility","Photo.Video","Food.health","SNS","Development"];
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

test('private Drive feed is read only with the configured token and reflects file edits', () => {
  const code = readFileSync(new URL('../src/Code.js', import.meta.url), 'utf8');
  let expected="test-only-token", fileId="test-feed-file", reads=0, raw, throwRead=false;
  const ctx=vm.createContext({
    ContentService: {MimeType:{JSON:"application/json"}, createTextOutput(body){return {body,setMimeType(){return {body}}}}},
    PropertiesService: {getScriptProperties(){return {getProperty(key){return key==="WIDGET_FEED_TOKEN"?expected:fileId}}}},
    DriveApp: {getFileById(id){assert.equal(id,fileId);reads++;if(throwRead)throw Error("read failure");return {getBlob(){return {getDataAsString(encoding){assert.equal(encoding,"UTF-8");return raw}}}}}}
  });
  vm.runInContext(code,ctx,{filename:fileURLToPath(new URL("../src/Code.js",import.meta.url))});
  const get=(parameter)=>JSON.parse(ctx.doGet({parameter}).body);
  const sample=get({});
  const privateFeed=structuredClone(sample);
  privateFeed.board.objects.find(x=>x.id==="message").text="Private example";
  raw=JSON.stringify(privateFeed);
  for(const token of ["wrong","",null,123])assert.deepEqual(get({token}),{ok:false,error:"unauthorized"});
  assert.equal(reads,0);
  expected="";assert.deepEqual(get({token:"test-only-token"}),{ok:false,error:"unauthorized"});
  expected="test-only-token";fileId="";assert.deepEqual(get({token:expected}),{ok:false,error:"unauthorized"});
  fileId="test-feed-file";assert.equal(reads,0);
  assert.deepEqual(get({token:expected}),privateFeed);
  assert.equal(reads,1);
  privateFeed.board.objects.find(x=>x.id==="message").text="Edited";
  raw=JSON.stringify(privateFeed);
  assert.deepEqual(get({action:"widget",token:expected}),privateFeed);
  assert.deepEqual(get({}),sample);
  assert.equal(reads,2);
  for(const bad of ["not json","null",JSON.stringify({...privateFeed,version:2}),JSON.stringify({...privateFeed,board:null}),JSON.stringify({...privateFeed,board:{}}),JSON.stringify({...privateFeed,launchers:null}),JSON.stringify({...privateFeed,launchers:[]})]){
    raw=bad;assert.deepEqual(get({token:expected}),{ok:false,error:"invalid_feed"});
  }
  throwRead=true;assert.deepEqual(get({token:expected}),{ok:false,error:"invalid_feed"});
  assert.throws(()=>ctx.verifyPrivateFeed(),/read failure/);
  throwRead=false;raw=JSON.stringify(privateFeed);
  assert.equal(ctx.verifyPrivateFeed(),true);
  fileId="";assert.throws(()=>ctx.verifyPrivateFeed(),/Set the widget feed/);
  fileId="test-feed-file";expected="";assert.throws(()=>ctx.verifyPrivateFeed(),/Set the widget feed/);
});
