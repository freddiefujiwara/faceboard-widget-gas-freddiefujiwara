import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const code=readFileSync(new URL('../src/Code.js', import.meta.url),'utf8');
const path=fileURLToPath(new URL('../src/Code.js',import.meta.url));
const json=value=>JSON.parse(JSON.stringify(value));
const ids=['sns-row-0-col-0','sns-row-0-col-1','sns-row-0-col-2'];
function harness(){
  const state={props:{WIDGET_FEED_FILE_ID:'private-file',WIDGET_FEED_TOKEN:'private-token',READER_GAS_URL:'https://script.google.com/macros/s/dummy/exec',READER_GAS_TOKEN:'reader & secret'},cache:new Map(),fetches:0,reads:0,locks:0,released:0,status:200,body:JSON.stringify({ok:true,snsUnreadBySns:{x:0,instagram:5,threads:2}}),locked:true};
  const properties={
    getProperty:key=>state.props[key]??null,
    setProperty(key,value){if(state.meterError)throw Error('meter down');state.props[key]=value},
    getProperties(){if(state.statsError)throw Error('properties down');return {...state.props}},
    deleteProperty(key){delete state.props[key]}
  };
  class MockDate extends Date {constructor(...args){super(...(args.length?args:[Date.parse('2026-12-31T12:00:00+09:00')]))}static now(){return Date.parse('2026-12-31T12:00:00+09:00')}}
  const ctx=vm.createContext({
    Date:MockDate,
    ContentService:{MimeType:{JSON:'application/json'},createTextOutput(body){return {setMimeType(){return {body}}}}},
    PropertiesService:{getScriptProperties(){return properties}},
    DriveApp:{getFileById(id){assert.equal(id,'private-file');state.reads++;return {getBlob(){return {getDataAsString(){return JSON.stringify(state.feed)}}}}}},
    CacheService:{getScriptCache(){if(state.cacheError)throw Error('cache down');return {get(key){if(state.afterLock){const value=state.afterLock;state.afterLock=null;return value()}return state.cache.get(key)??null},put(key,value,ttl){assert.equal(ttl,900);state.cache.set(key,value)}}}},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},formatDate(date,zone,format){assert.equal(zone,'America/Los_Angeles');assert.equal(format,'yyyy-MM-dd');return '2026-12-30'},computeDigest(algorithm,value){return createHash(algorithm).update(value).digest()},base64EncodeWebSafe(value){return value.toString('base64url')}},
    LockService:{getScriptLock(){return {tryLock(timeout){assert.equal(timeout,100);state.locks++;if(state.concurrent)state.afterLock=()=>JSON.stringify({x:6,instagram:7,threads:8});return state.locked},releaseLock(){state.released++}}}},
    UrlFetchApp:{fetch(url,options){state.fetches++;assert.equal(url,state.props.READER_GAS_URL+'?action=statusboard_summary&token='+encodeURIComponent(state.props.READER_GAS_TOKEN));assert.equal(options.muteHttpExceptions,true);if(state.fetchError)throw Error('network');return {getResponseCode(){return state.status},getContentText(){return state.body}}}}
  });
  vm.runInContext(code,ctx,{filename:path});
  const get=parameter=>JSON.parse(ctx.doGet({parameter}).body);
  const sample=get({});
  state.feed=json(sample);
  for(const id of ids) state.feed.slots[0].board.objects.push({type:'text',id,text:'sample',x:0,y:0,w:100,h:30,color:'#ffffff'});
  const personal=()=>get({token:'private-token'});
  const labels=feed=>ids.map(id=>feed.slots[0].board.objects.find(x=>x.id===id).text);
  return {state,ctx,properties,get,sample,personal,labels};
}

test('private feed only: preserves other board objects and launchers; valid zero; cache for repeated calls',()=>{
  const {state,get,sample,personal,labels,ctx}=harness();
  assert.deepEqual(get({}),sample);
  assert.deepEqual(get({token:'wrong'}),{ok:false,error:'unauthorized'});
  assert.equal(state.reads,0);assert.equal(state.fetches,0);
  const first=personal();
  assert.deepEqual(labels(first),['0','5','2']);
  assert.deepEqual(first.slots[1].launchers,state.feed.slots[1].launchers);
  assert.equal(first.board,undefined);assert.equal(first.launchers,undefined);
  assert.deepEqual(first.slots[0].board.objects.slice(0,-3),state.feed.slots[0].board.objects.slice(0,-3));
  assert.deepEqual(labels(state.feed),['sample','sample','sample']);
  assert.deepEqual(labels(personal()),['0','5','2']);
  assert.equal(state.fetches,1);assert.equal(state.released,1);
  assert.equal(ctx.verifyReaderSummary(),true);
  state.props.READER_GAS_TOKEN='new token';
  personal();assert.equal(state.fetches,2);
});
test('partial results only count real non-negative integers and never invent missing values',()=>{
  const {state,personal,labels}=harness();
  state.body=JSON.stringify({ok:true,snsUnreadBySns:{x:4,instagram:-1,threads:'3'}});
  assert.deepEqual(labels(personal()),['4','—','—']);
  state.cache.clear();state.body=JSON.stringify({ok:true,snsUnreadBySns:{x:1.2,instagram:null}});
  assert.deepEqual(labels(personal()),['—','—','—']);
});
test('missing/invalid config, missing data, invalid HTTP and JSON, or network failure: no private values and no repeated fetch',()=>{
  const {state,personal,labels,ctx}=harness();
  for(const key of ['READER_GAS_URL','READER_GAS_TOKEN']){
    const prev=state.props[key];delete state.props[key];
    assert.deepEqual(labels(personal()),['—','—','—']);state.props[key]=prev;
  }
  const prev=state.props.READER_GAS_URL;
  state.props.READER_GAS_URL='https://unrelated.invalid/exec';
  assert.deepEqual(labels(personal()),['—','—','—']);assert.equal(state.fetches,0);
  state.props.READER_GAS_URL=prev;
  for(const config of [
    {status:403,body:'{}'},{status:200,body:'not JSON'},
    {status:200,body:'{"ok":false}'},{status:200,body:'{"ok":true}'},
    {status:200,body:'null'},{status:200,fetchError:true}
  ]){
    state.cache.clear();Object.assign(state,config);const before=state.fetches;
    assert.deepEqual(labels(personal()),['—','—','—']);
    assert.deepEqual(labels(personal()),['—','—','—']);
    assert.equal(state.fetches,before+1);
  }
  assert.throws(()=>ctx.verifyReaderSummary(),/Reader summary unavailable/);
  state.cacheError=true;assert.deepEqual(labels(personal()),['—','—','—']);
});
test('lock contention avoids duplicate fetch and rechecks cache after lock acquisition',()=>{
  const {state,personal,labels}=harness();
  state.locked=false;assert.deepEqual(labels(personal()),['—','—','—']);assert.equal(state.fetches,0);
  state.locked=true;state.concurrent=true;
  assert.deepEqual(labels(personal()),['6','7','8']);assert.equal(state.fetches,0);assert.equal(state.released,1);
});
test('does not fetch for boards lacking the three expected text objects',()=>{
  const {state,personal}=harness();
  state.feed.slots[0].board.objects.pop();
  // Board objects and launchers are untouched; the only addition
  // is the generated palette on the board slot.
  let got=personal();
  assert.deepEqual(got.slots[0].board.objects,state.feed.slots[0].board.objects);
  assert.deepEqual(got.slots[1],state.feed.slots[1]);
  assert.equal(got.slots[0].palette.light['#ffffff'],'#FFFFFF');
  assert.equal(got.slots[0].palette.dark['#ffffff'],'#172833');
  assert.equal(state.fetches,0);
  state.feed.slots[0].board.objects.push(null);
  state.feed.slots[0].board.objects.push({id:ids[2],type:'rect'});
  got=personal();
  assert.deepEqual(got.slots[0].board.objects,state.feed.slots[0].board.objects);
  assert.equal(state.fetches,0);
});

test('record each outbound request exactly once, Pacific-day keys, cache hit adds zero, 14-day retention, dedicated stats auth',()=>{
  const {state,get,personal}=harness();
  state.props.URLFETCH_STATS_TOKEN='stats-only';
  state.props['urlfetch_count_2026-12-30']='4';
  state.props['urlfetch_count_2026-12-16']='7';
  state.props['urlfetch_count_2026-12-17']='3';
  state.props['urlfetch_count_2026-12-28']='invalid';
  assert.deepEqual(get({action:'urlfetch_stats'}),{ok:false});
  assert.deepEqual(get({action:'urlfetch_stats',token:123}),{ok:false});
  assert.deepEqual(get({action:'urlfetch_stats',token:'private-token'}),{ok:false});
  personal();personal();
  assert.equal(state.fetches,1);
  assert.deepEqual(get({action:'urlfetch_stats',token:'stats-only'}),{ok:true,counts:{'2026-12-17':3,'2026-12-30':5}});
  state.cache.clear();state.fetchError=true;personal();assert.equal(state.props['urlfetch_count_2026-12-30'],'6');
  state.cache.clear();state.props['urlfetch_count_2026-12-30']='invalid';personal();
  assert.equal(state.props['urlfetch_count_2026-12-30'],'1');
  state.cache.clear();state.props['urlfetch_count_2026-12-30']='-1';personal();assert.equal(state.props['urlfetch_count_2026-12-30'],'1');
  delete state.props.URLFETCH_STATS_TOKEN;assert.deepEqual(get({action:'urlfetch_stats',token:'stats-only'}),{ok:false});
  state.props.URLFETCH_STATS_TOKEN='stats-only';state.statsError=true;assert.deepEqual(get({action:'urlfetch_stats',token:'stats-only'}),{ok:false});
});
test('does not make unrecorded requests when metering fails',()=>{
  const {state,personal,labels}=harness();
  state.meterError=true;assert.deepEqual(labels(personal()),['—','—','—']);
  assert.equal(state.fetches,0);
});
