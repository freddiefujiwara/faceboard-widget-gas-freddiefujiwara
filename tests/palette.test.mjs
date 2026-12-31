import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const code=readFileSync(new URL('../src/Code.js',import.meta.url),'utf8');
const path=fileURLToPath(new URL('../src/Code.js',import.meta.url));
function harness(){
  let raw='';
  class MockDate extends Date {constructor(...args){super(...(args.length?args:[Date.parse('2026-12-31T12:00:00+09:00')]))}static now(){return Date.parse('2026-12-31T12:00:00+09:00')}}
  const ctx=vm.createContext({
    Date:MockDate,
    ContentService:{MimeType:{JSON:'application/json'},
      createTextOutput(body){return {setMimeType(){return {body}}}}},
    PropertiesService:{getScriptProperties(){return {
      getProperty:k=>k==='WIDGET_FEED_TOKEN'?'private':'feed'}}},
    DriveApp:{getFileById(){return {getBlob(){return {
      getDataAsString(){return raw}}}}}}
  });
  vm.runInContext(code,ctx,{filename:path});
  return {ctx,setFeed:feed=>{raw=JSON.stringify(feed)},
    get:parameter=>JSON.parse(ctx.doGet({parameter}).body)};
}
const board=(objects,extra={})=>({schema:2,demo:true,...extra,objects});
const rect=(id,color)=>({id,type:'rect',x:0,y:0,w:100,h:100,...(color?{color}:{})});
const text=(id,color)=>({id,type:'text',text:id,x:0,y:0,w:100,h:40,color});
const launchers=[{name:'One',type:'app',url:'demoapp://',
  icon:'https://example.com/i.png'}];
// The dashboard board as shipped: authored dark, seven colors.
const dashboard=board([
  rect('base','#17242D'),text('date','#F2F5F5'),text('updated','#78909D'),
  rect('rule','#354953'),text('accent','#9CBEC2'),text('label','#A7B9C3'),
  text('value','#B0D7C5'),{id:'icon',type:'image',x:0,y:0,w:10,h:10,
    src:'data:image/png;base64,aA=='}],{orientation:'landscape'});

test('every pattern ships a complete palette on every board slot',()=>{
  const {setFeed,get}=harness();
  const patterns={
    'board+icon-grid':[{type:'board',board:dashboard,weight:430},
      {type:'icon-grid',columns:4,launchers,weight:770}],
    'board+text-grid':[{type:'board',board:dashboard,weight:430},
      {type:'text-grid',columns:4,launchers,weight:770}],
    'full-board':[{type:'board',board:dashboard,weight:1200}],
    'two-boards':[{type:'board',board:dashboard},
      {type:'board',board:board([rect('bg','#FFFFFF'),
        text('msg','#1A1A1A')],{orientation:'portrait'})}],
    'board+text':[{type:'board',board:dashboard},
      {type:'text',text:'Hello'}],
  };
  for(const [pattern,slots] of Object.entries(patterns)){
    setFeed({version:1,theme:'system',slots});
    const feed=get({token:'private'});
    for(const slot of feed.slots){
      if(slot.type!=='board'){assert.equal(slot.palette,undefined,pattern);continue;}
      const colors=[...new Set(slot.board.objects.map(o=>o.color).filter(Boolean))];
      for(const side of ['light','dark']){
        assert.ok(slot.palette[side],pattern+' '+side);
        // No missing color: every authored color is in both tables.
        for(const color of colors)
          assert.match(slot.palette[side][color],/^#[0-9A-F]{6}$/i,
            pattern+' '+side+' '+color);
      }
    }
  }
  // Dashboard colors map to the hand-picked pairs: white ground and
  // near-black text in light, authored colors unchanged in dark.
  setFeed({version:1,theme:'system',slots:patterns['board+icon-grid']});
  const palette=get({token:'private'}).slots[0].palette;
  assert.deepEqual(palette.light,{'#17242D':'#FFFFFF','#F2F5F5':'#1A1A1A',
    '#78909D':'#5A5A5A','#354953':'#D9D9D9','#9CBEC2':'#3F6B5E',
    '#A7B9C3':'#444444','#B0D7C5':'#1F6B45'});
  assert.deepEqual(palette.dark,{'#17242D':'#172833','#F2F5F5':'#F2F5F5',
    '#78909D':'#78909D','#354953':'#354953','#9CBEC2':'#9CBEC2',
    '#A7B9C3':'#A7B9C3','#B0D7C5':'#B0D7C5'});
});

test('sample feed board carries a palette too',()=>{
  const {get}=harness();
  const sample=get({});
  const slot=sample.slots[0];
  const colors=[...new Set(slot.board.objects.map(o=>o.color).filter(Boolean))];
  assert.ok(colors.length>0);
  for(const side of ['light','dark'])
    for(const color of colors)
      assert.match(slot.palette[side][color],/^#[0-9A-F]{6}$/i,side+' '+color);
  // Authored light: light keeps the face, dark goes neutral-dark.
  assert.equal(slot.palette.light['#E4EBEF'],'#E4EBEF');
  assert.equal(slot.palette.dark['#E4EBEF'],'#202124');
  assert.equal(slot.palette.dark['#314D60'],'#F5F5F3');
  assert.equal(slot.palette.dark['#E2D6D6'],'#7D6468');
});

test('unknown colors mirror from the authored scheme',()=>{
  const {ctx}=harness();
  const mirror=vm.runInContext('mirroredColor_',ctx);
  // Every hue sector, gray, and near-black/near-white desaturation.
  for(const color of ['#FF0000','#FFFF00','#00FF00','#00FFFF','#0000FF',
      '#FF00FF','#808080','#101418','#F4F6F7','#336699','#99CCFF'])
    assert.match(mirror(color),/^#[0-9A-F]{6}$/,color);
  assert.equal(mirror('#000000'),'#FFFFFF');
  assert.equal(mirror('#FFFFFF'),'#000000');
  assert.equal(mirror('#808080'),'#7F7F7F');
  const paletteOf=slot=>JSON.parse(JSON.stringify(vm.runInContext('boardPalette_',ctx)(slot)));
  // Dark-authored unknown board: dark is identity, light mirrors.
  const darkBoard=paletteOf({type:'board',board:board([
    rect('bg','#202020'),text('t','#336699'),rect('plain'),
    rect('bad','red'),text('dup','#336699'),text('case','#336699'.toLowerCase())])});
  assert.equal(darkBoard.dark['#202020'],'#202020');
  assert.equal(darkBoard.light['#202020'],mirror('#202020'));
  assert.equal(darkBoard.dark['#336699'],'#336699');
  assert.equal(darkBoard.light['#336699'],mirror('#336699'));
  assert.deepEqual(Object.keys(darkBoard.light),['#202020','#336699']);
  // Light-authored unknown board: light is identity, dark mirrors.
  const lightBoard=paletteOf({type:'board',board:board([
    rect('bg','#F0F0F0'),text('t','#336699')])});
  assert.equal(lightBoard.light['#F0F0F0'],'#F0F0F0');
  assert.equal(lightBoard.dark['#F0F0F0'],mirror('#F0F0F0'));
  assert.equal(lightBoard.light['#336699'],'#336699');
  assert.equal(lightBoard.dark['#336699'],mirror('#336699'));
  // No colored objects: both tables exist and are empty.
  assert.deepEqual(paletteOf({type:'board',board:board([rect('plain')])}),
    {light:{},dark:{}});
  assert.deepEqual(paletteOf({type:'board',board:board([
    {id:'img',type:'image',x:0,y:0,w:10,h:10,src:'data:image/png;base64,aA=='},
    null])}),{light:{},dark:{}});
});

test('authored palette wins entry by entry and is completed',()=>{
  const {ctx}=harness();
  const paletteOf=slot=>JSON.parse(JSON.stringify(vm.runInContext('boardPalette_',ctx)(slot)));
  const slot={type:'board',board:dashboard,palette:{
    light:{'#17242D':'#FAFAFA','not-a-color':'#FFFFFF','#123456':'white',
      '#234567':42},
    dark:{'#F2F5F5':'#EEEEEE'}}};
  const palette=paletteOf(slot);
  assert.equal(palette.light['#17242D'],'#FAFAFA'); // authored wins
  assert.equal(palette.light['#F2F5F5'],'#1A1A1A'); // completed
  assert.equal(palette.dark['#F2F5F5'],'#EEEEEE');
  assert.equal(palette.dark['#17242D'],'#172833'); // completed
  assert.equal(palette.light['not-a-color'],undefined); // invalid dropped
  assert.equal(palette.light['#123456'],undefined);
  assert.equal(palette.light['#234567'],undefined);
  // Malformed authored palettes are replaced, not propagated.
  for(const bad of [null,[],'palette',42,
      {light:null},{light:[]},{dark:'x'},{sepia:{'#17242D':'#FFFFFF'}}]){
    const p=paletteOf({type:'board',board:dashboard,palette:bad});
    assert.equal(p.light['#17242D'],'#FFFFFF',JSON.stringify(bad));
    assert.equal(p.dark['#17242D'],'#172833',JSON.stringify(bad));
  }
  // The table stays within the client limit of 64 entries per side.
  const many=Object.fromEntries(Array.from({length:80},
    (_,i)=>['#'+i.toString(16).padStart(6,'0'),'#FFFFFF']));
  const capped=paletteOf({type:'board',board:dashboard,palette:{light:many}});
  assert.equal(Object.keys(capped.light).length,64);
});
