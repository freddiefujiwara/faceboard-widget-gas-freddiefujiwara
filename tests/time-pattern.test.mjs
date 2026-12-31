import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {validateBoard} from 'board-json';

const code=readFileSync(new URL('../src/Code.js',import.meta.url),'utf8');
const path=fileURLToPath(new URL('../src/Code.js',import.meta.url));
const board=(id='bg')=>({schema:2,demo:true,orientation:'landscape',
  objects:[{id,type:'rect',x:0,y:0,w:1200,h:675,color:'#17242D'}]});
const launchers=[{name:'One',type:'app',url:'demoapp://',
  icon:'https://example.com/i.png'}];
const normalFeed=()=>({version:1,theme:'muted',widgetUrl:'https://example.com/',
  slots:[{type:'board',weight:430,url:'https://example.com/board',board:board()},
    {type:'icon-grid',weight:770,columns:4,launchers}]});
const graphFeed=()=>({version:1,theme:'system',widgetUrl:'https://example.com/',
  board:board('legacy'),boardUrl:'https://example.com/legacy',launchers,
  slots:[{type:'board',weight:600,url:'prefs:root',board:board('old-a')},
    {type:'board',weight:600,url:'prefs:root',board:board('old-b')}]});

function datePlus(base,days){
  const d=new Date(Date.parse(base+'T00:00:00+09:00')+days*86400000+9*3600000);
  return d.toISOString().slice(0,10);
}
function sheets(){
  const activity=[['date','hour','user_message_count']];
  for(let h=0;h<24;h++)activity.push(['2030-01-01',h,h===15?29:h%5]);
  activity.push(['2029-12-31',1,99],['2030-01-01',24,5],
    ['2030-01-01','x',5],['2030-01-01',2,'x'],
    [new Date('2030-01-01T00:00:00+09:00'),'3','4']);
  const sleep=[['date','sleep_start_est','sleep_end_est','duration_minutes_est']];
  for(let i=0;i<40;i++){
    const date=datePlus('2029-11-23',i);
    sleep.push([date,'22:27','04:14',280+(i%10)*10]);
  }
  sleep.push(['2030-01-02','22:00','05:00',999],
    ['bad','22:00','05:00',300],['2029-11-01','22:00','05:00','x']);
  return {
    chat_activity_daily_hours:activity,
    sleep_estimates:[sleep[0],...sleep.slice(1).reverse()],
    home_segments:[['date','start_minute','end_minute','state'],
      ['2030-01-01',166,245,'out'],['2030-01-01',653,926,'out'],
      ['2030-01-01',1031,1042,'out'],['2030-01-01',1053,1440,'out'],
      ['2030-01-01',100,200,'home'],['2029-12-31',100,200,'out'],
      ['2030-01-01',200,100,'out'],['2030-01-01','x',200,'out']],
    work_segments:[['date','start_minute','end_minute','state'],
      ['2030-01-01',540,720,'work'],['2030-01-01',800,900,'home']]
  };
}
function harness(){
  const state={now:Date.parse('2030-01-02T12:00:00+09:00'),
    props:{WIDGET_FEED_TOKEN:'private',WIDGET_FEED_FILE_ID:'feed',
      HEALTH_SPREADSHEET_ID:'sheet-id'},
    feed:normalFeed(),sheets:sheets(),sheetError:false,fetches:0,opened:0};
  class MockDate extends Date{
    constructor(...args){super(...(args.length?args:[state.now]))}
    static now(){return state.now}
  }
  const ctx=vm.createContext({
    Date:MockDate,console,
    ContentService:{MimeType:{JSON:'application/json'},
      createTextOutput(body){return{setMimeType(){return{body}}}}},
    PropertiesService:{getScriptProperties(){return{
      getProperty:k=>state.props[k]??null}}},
    DriveApp:{getFileById(){return{getBlob(){return{
      getDataAsString(){return JSON.stringify(state.feed)}}}}}},
    SpreadsheetApp:{openById(id){
      assert.equal(id,'sheet-id');state.opened++;
      if(state.sheetError)throw Error('sheet down');
      return{getSheetByName(name){
        const rows=state.sheets[name];
        return rows?{getDataRange(){return{getValues(){return rows}}}}:null;
      }};
    }},
    UrlFetchApp:{fetch(){state.fetches++;throw Error('no fetch expected')},
      fetchAll(){state.fetches++;throw Error('no fetch expected')}}
  });
  vm.runInContext(code,ctx,{filename:path});
  const at=(time,feed)=>{
    state.now=Date.parse('2030-01-02T'+time+':00+09:00');
    if(feed)state.feed=feed;
    return JSON.parse(ctx.doGet({parameter:{token:'private'}}).body);
  };
  return{state,ctx,at};
}

test('boundaries: sleep 22:00-04:00, graphs 07:00-08:00, normal otherwise',()=>{
  const{state,at}=harness();
  const kind=feed=>feed.slots.map(s=>s.type).join('+');
  assert.equal(kind(at('21:59',normalFeed())),'board+icon-grid');
  assert.equal(kind(at('22:00')),'board');
  assert.equal(kind(at('03:59')),'board');
  assert.equal(kind(at('04:00')),'board+icon-grid');
  assert.equal(kind(at('06:59')),'board+icon-grid');
  assert.equal(kind(at('07:00')),'board+board');
  assert.equal(kind(at('07:59')),'board+board');
  assert.equal(kind(at('08:00')),'board+icon-grid');
  assert.equal(state.fetches,0);
});

test('sleep pattern: portrait sleeping face, system theme, palette, no fallback url',()=>{
  const{at}=harness();
  const feed=at('23:30',graphFeed());
  assert.equal(feed.theme,'system');
  assert.equal('widgetUrl'in feed,false);
  assert.equal('_legacy'in feed,false);
  assert.equal(feed.slots.length,1);
  assert.equal(feed.slots[0].weight,1200);
  assert.equal(feed.slots[0].board.orientation,'portrait');
  assert.ok(feed.slots[0].palette.light&&feed.slots[0].palette.dark);
  const texts=feed.slots[0].board.objects.filter(o=>o.type==='text')
    .map(o=>o.text);
  assert.deepEqual(texts,['Zzz','おやすみなさい']);
  validateBoard(feed.slots[0].board);
});

test('morning graphs are generated from the health sheet for yesterday',()=>{
  const{state,at}=harness();
  const feed=at('07:30',graphFeed());
  assert.equal(feed.theme,'system');
  assert.equal('widgetUrl'in feed,false);
  assert.deepEqual(feed.slots.map(s=>[s.type,s.weight,s.url]),
    [['board',600,'prefs:root'],['board',600,'prefs:root']]);
  for(const slot of feed.slots){
    validateBoard(slot.board);
    assert.ok(slot.board.objects.length<=50);
    assert.ok(slot.palette.light&&slot.palette.dark);
    const colors=new Set(slot.board.objects.map(o=>o.color).filter(Boolean));
    assert.deepEqual([...colors].sort(),['#17242D','#9CBEC2','#F2F5F5']);
  }
  const upper=Object.fromEntries(feed.slots[0].board.objects.map(o=>[o.id,o]));
  assert.match(upper.subtitle.text,/2030-01-01 .*合計\d+回 最大15時台29回/);
  assert.match(upper.legend.text,/淡い帯＝推定睡眠.*濃い帯＝外出.*中間の帯＝勤務.*棒＝活動量/);
  assert.match(upper.caption1.text,/推定睡眠（22:27–04:14、/);
  assert.match(upper.caption1.text,/勤務（09:00–12:00、3時間）/);
  assert.match(upper.caption2.text,/外出（02:46–04:05、1時間19分）/);
  const lower=Object.fromEntries(feed.slots[1].board.objects.map(o=>[o.id,o]));
  assert.match(lower.subtitle.text,/直近30日 2029-12-03〜2030-01-01 最新\d+分/);
  assert.equal(state.fetches,0);
  assert.ok(state.opened>0);
});

test('normal pattern rebuilds board+grid from legacy fields when slots hold graphs',()=>{
  const{at}=harness();
  const feed=at('12:00',graphFeed());
  assert.deepEqual(feed.slots.map(s=>[s.type,s.weight]),
    [['board',430],['icon-grid',770]]);
  assert.equal(feed.slots[0].url,'https://example.com/legacy');
  assert.equal(feed.slots[0].board.objects[0].id,'legacy');
  assert.equal(feed.slots[1].gridLines,false);
  assert.deepEqual(feed.slots[1].launchers,launchers);
  assert.equal(feed.widgetUrl,'https://example.com/');
  assert.equal('board'in feed,false);
  assert.equal('launchers'in feed,false);
  // Without a legacy board url the slot simply has no url.
  const noUrl=graphFeed();delete noUrl.boardUrl;
  assert.equal('url'in at('12:00',noUrl).slots[0],false);
  // Without legacy fields the current slots are kept as they are.
  const bare=graphFeed();delete bare.board;delete bare.launchers;
  assert.deepEqual(at('12:00',bare).slots.map(s=>s.board.objects[0].id),
    ['old-a','old-b']);
});

test('graph fallbacks: no sheet config or unreadable sheet keeps two boards, else normal',()=>{
  const{state,at}=harness();
  delete state.props.HEALTH_SPREADSHEET_ID;
  let feed=at('07:30',graphFeed());
  assert.deepEqual(feed.slots.map(s=>s.board.objects[0].id),['old-a','old-b']);
  assert.equal('widgetUrl'in feed,false);
  feed=at('07:30',normalFeed());
  assert.deepEqual(feed.slots.map(s=>s.type),['board','icon-grid']);
  state.props.HEALTH_SPREADSHEET_ID='sheet-id';
  state.sheetError=true;
  feed=at('07:30',graphFeed());
  assert.deepEqual(feed.slots.map(s=>s.board.objects[0].id),['old-a','old-b']);
  // Missing sheets and insufficient data also fall back.
  state.sheetError=false;state.sheets={};
  feed=at('07:30',graphFeed());
  assert.deepEqual(feed.slots.map(s=>s.board.objects[0].id),['old-a','old-b']);
  state.sheets=sheets();state.sheets.chat_activity_daily_hours=[['date']];
  feed=at('07:30',graphFeed());
  assert.deepEqual(feed.slots.map(s=>s.board.objects[0].id),['old-a','old-b']);
  state.sheets=sheets();
  state.sheets.sleep_estimates=state.sheets.sleep_estimates.slice(0,5);
  feed=at('07:30',graphFeed());
  assert.deepEqual(feed.slots.map(s=>s.board.objects[0].id),['old-a','old-b']);
});

test('graph edges: no wake row, no segments, short sleep history, many bands capped at 50 objects',()=>{
  const{state,at}=harness();
  state.sheets=sheets();
  // Wake row for yesterday removed; only 10 sleep rows remain.
  state.sheets.sleep_estimates=[['date','s','e','m'],
    ...Array.from({length:10},(_,i)=>[datePlus('2029-12-22',i),'23:00','05:00',300])];
  state.sheets.home_segments=[['date','s','e','state']];
  state.sheets.work_segments=[['date','s','e','state']];
  let feed=at('07:30',graphFeed());
  let upper=Object.fromEntries(feed.slots[0].board.objects.map(o=>[o.id,o]));
  assert.match(upper.caption1.text,/推定睡眠なし　勤務帯はなし/);
  assert.equal(upper.caption2.text,'外出なし');
  assert.equal(upper.legend.text,'棒＝活動量');
  let lower=Object.fromEntries(feed.slots[1].board.objects.map(o=>[o.id,o]));
  assert.match(lower.subtitle.text,/直近4日/);
  // Every hour busy and many long bands: labels then bands are trimmed.
  state.sheets=sheets();
  state.sheets.chat_activity_daily_hours=[['date','h','c'],
    ...Array.from({length:24},(_,h)=>['2030-01-01',h,45])];
  state.sheets.home_segments=[['date','s','e','state'],
    ...Array.from({length:10},(_,i)=>['2030-01-01',i*130,i*130+70,'out'])];
  feed=at('07:30',graphFeed());
  assert.ok(feed.slots[0].board.objects.length<=50);
  validateBoard(feed.slots[0].board);
  upper=Object.fromEntries(feed.slots[0].board.objects.map(o=>[o.id,o]));
  assert.match(upper.subtitle.text,/最大0時台45回/);
});

test('cell parsing variants and verifyGraphSource',()=>{
  const{state,ctx,at}=harness();
  assert.equal(ctx.cellMinute_(new Date('2030-01-01T04:14:00+09:00')),254);
  assert.equal(ctx.cellMinute_(0.5),720);
  assert.equal(ctx.cellMinute_('bad'),null);
  assert.equal(ctx.cellDate_(new Date('2030-01-01T12:00:00+09:00')),'2030-01-01');
  assert.equal(ctx.durationText_(45),'45分');
  assert.equal(ctx.durationText_(120),'2時間');
  assert.equal(ctx.verifyGraphSource(),true);
  delete state.props.HEALTH_SPREADSHEET_ID;
  assert.throws(()=>ctx.verifyGraphSource(),/HEALTH_SPREADSHEET_ID/);
  state.props.HEALTH_SPREADSHEET_ID='sheet-id';
  delete state.sheets.work_segments;
  assert.throws(()=>ctx.verifyGraphSource(),/Missing sheet: work_segments/);
  // A wake row with an unreadable end time produces no sleep band,
  // and an unreadable start time captions as 00:00.
  state.sheets=sheets();
  const wake=state.sheets.sleep_estimates.find(r=>r[0]==='2030-01-01');
  wake[2]='bad';
  let feed=at('07:30',graphFeed());
  let upper=Object.fromEntries(feed.slots[0].board.objects.map(o=>[o.id,o]));
  assert.match(upper.caption1.text,/推定睡眠なし/);
  state.sheets=sheets();
  const wake2=state.sheets.sleep_estimates.find(r=>r[0]==='2030-01-01');
  wake2[1]='bad';
  feed=at('07:30',graphFeed());
  upper=Object.fromEntries(feed.slots[0].board.objects.map(o=>[o.id,o]));
  assert.match(upper.caption1.text,/推定睡眠（00:00–04:14、/);
});
