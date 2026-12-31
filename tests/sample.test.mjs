import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from "node:url";
import { validateBoard } from 'board-json';

test('Apps Script doGet returns a JSON feed with no service or secret access', () => {
  const code = readFileSync(new URL('../src/Code.js', import.meta.url), 'utf8');
  class MockDate extends Date {constructor(...args){super(...(args.length?args:[Date.parse('2026-12-31T12:00:00+09:00')]))}static now(){return Date.parse('2026-12-31T12:00:00+09:00')}}
  const ctx = vm.createContext({
    Date: MockDate,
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
  assert.equal(feed.slots[0].board.schema, 2);
  assert.equal(feed.slots[0].board.orientation, 'landscape');
  assert.deepEqual(validateBoard(feed.slots[0].board).objects.map(x=>x.id), feed.slots[0].board.objects.map(x=>x.id));
  assert.ok(feed.slots[0].board.objects.some(x=>x.id==='face'));
  assert.ok(feed.slots[0].board.objects.every(x=>!x.animation));
  assert.match(feed.slots[0].url, /^https:\/\//);
  assert.deepEqual(feed.slots.map(x=>[x.type,x.weight]), [['board',430],['icon-grid',770]]);
  assert.equal(feed.slots[1].columns, 4);
  assert.equal(feed.slots[1].gridLines, false);
  assert.deepEqual(Object.keys(feed), ['version','slots']);
  assert.equal(feed.slots[1].launchers.length, 16);
  assert.equal(new Set(feed.slots[1].launchers.map(x=>x.name)).size, 16);
  const shortcutNames = ["Pay","Home.control","Self-Dev","Mobility","Photo.Video","Food.health","SNS","Development"];
  assert.deepEqual(feed.slots[1].launchers.slice(0,8).map(x=>x.name), shortcutNames);
  assert.deepEqual(feed.slots[1].launchers.slice(0,8).map(x=>x.type), Array(8).fill("shortcut"));
  assert.deepEqual(feed.slots[1].launchers.slice(0,8).map(x=>x.url), shortcutNames.map(name=>"shortcuts://run-shortcut?name="+encodeURIComponent(name)));
  assert.deepEqual(feed.slots[1].launchers.slice(8).map(x=>x.name), ["Calendar","Mail","Maps","Weather","Tasks","ChatGPT","Gemini","Claude"]);
  assert.deepEqual([...new Set(feed.slots[1].launchers.map(x=>x.type))].sort(), ["app","shortcut","web"]);
  for (const i of feed.slots[1].launchers) {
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
  assert.deepEqual(JSON.parse(ctx.doGet({parameter: {action:"urlfetch_stats"}}).body), {ok:false});
});

test('private Drive feed is read only with the configured token and reflects file edits', () => {
  const code = readFileSync(new URL('../src/Code.js', import.meta.url), 'utf8');
  let expected="test-only-token", fileId="test-feed-file", reads=0, raw, throwRead=false;
  class MockDate extends Date {constructor(...args){super(...(args.length?args:[Date.parse('2026-12-31T12:00:00+09:00')]))}static now(){return Date.parse('2026-12-31T12:00:00+09:00')}}
  const ctx=vm.createContext({
    Date:MockDate,
    ContentService: {MimeType:{JSON:"application/json"}, createTextOutput(body){return {body,setMimeType(){return {body}}}}},
    PropertiesService: {getScriptProperties(){return {getProperty(key){return key==="WIDGET_FEED_TOKEN"?expected:fileId}}}},
    DriveApp: {getFileById(id){assert.equal(id,fileId);reads++;if(throwRead)throw Error("read failure");return {getBlob(){return {getDataAsString(encoding){assert.equal(encoding,"UTF-8");return raw}}}}}}
  });
  vm.runInContext(code,ctx,{filename:fileURLToPath(new URL("../src/Code.js",import.meta.url))});
  const get=(parameter)=>JSON.parse(ctx.doGet({parameter}).body);
  const sample=get({});
  const privateFeed=structuredClone(sample);
  privateFeed.slots[0].board.objects.find(x=>x.id==="message").text="Private example";
  raw=JSON.stringify(privateFeed);
  for(const token of ["wrong","",null,123])assert.deepEqual(get({token}),{ok:false,error:"unauthorized"});
  assert.equal(reads,0);
  expected="";assert.deepEqual(get({token:"test-only-token"}),{ok:false,error:"unauthorized"});
  expected="test-only-token";fileId="";assert.deepEqual(get({token:expected}),{ok:false,error:"unauthorized"});
  fileId="test-feed-file";assert.equal(reads,0);
  assert.deepEqual(get({token:expected}),{...privateFeed,theme:'system'});
  assert.equal(reads,1);
  privateFeed.slots[0].board.objects.find(x=>x.id==="message").text="Edited";
  raw=JSON.stringify(privateFeed);
  assert.deepEqual(get({action:"widget",token:expected}),{...privateFeed,theme:'system'});
  assert.deepEqual(get({}),sample);
  assert.equal(reads,2);
  raw=JSON.stringify({...privateFeed,board:{objects:[]},boardUrl:'https://example.com/',launchers:[],mode:'grid',columns:4});
  assert.deepEqual(get({token:expected}),{...privateFeed,theme:'system'});
  // Grid lines are off from the delivery side: a Drive file without
  // gridLines still ships gridLines:false, for icon-grid and
  // text-grid alike, while an explicit gridLines:true wins.
  const noLines=structuredClone(privateFeed);
  delete noLines.slots[1].gridLines;
  raw=JSON.stringify(noLines);
  assert.equal(get({token:expected}).slots[1].gridLines,false);
  const textGrid=structuredClone(privateFeed);
  textGrid.slots[1].type='text-grid';delete textGrid.slots[1].gridLines;
  raw=JSON.stringify(textGrid);
  assert.equal(get({token:expected}).slots[1].gridLines,false);
  const withLines=structuredClone(privateFeed);
  withLines.slots[1].gridLines=true;
  raw=JSON.stringify(withLines);
  assert.equal(get({token:expected}).slots[1].gridLines,true);
  for(const bad of ["not json","null",JSON.stringify({...privateFeed,version:2}),JSON.stringify({...privateFeed,slots:null}),JSON.stringify({...privateFeed,slots:[]}),JSON.stringify({...privateFeed,slots:[null]}),JSON.stringify({...privateFeed,slots:[{type:'unknown'}]}),JSON.stringify({...privateFeed,slots:[{type:'text',text:'x'}]}),JSON.stringify({...privateFeed,slots:[{type:'board'}]}),JSON.stringify({...privateFeed,slots:[{type:'board',board:{}}]}),JSON.stringify({version:1,board:privateFeed.slots[0].board,launchers:privateFeed.slots[1].launchers})]){
    raw=bad;assert.deepEqual(get({token:expected}),{ok:false,error:"invalid_feed"});
  }
  throwRead=true;assert.deepEqual(get({token:expected}),{ok:false,error:"invalid_feed"});
  assert.throws(()=>ctx.verifyPrivateFeed(),/read failure/);
  throwRead=false;raw=JSON.stringify(privateFeed);
  assert.equal(ctx.verifyPrivateFeed(),true);
  fileId="";assert.throws(()=>ctx.verifyPrivateFeed(),/Set the widget feed/);
  fileId="test-feed-file";expected="";assert.throws(()=>ctx.verifyPrivateFeed(),/Set the widget feed/);
});
