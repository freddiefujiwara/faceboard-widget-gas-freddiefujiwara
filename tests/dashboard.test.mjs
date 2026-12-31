import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const code=readFileSync(new URL('../src/Code.js',import.meta.url),'utf8');
const path=fileURLToPath(new URL('../src/Code.js',import.meta.url));
const copy=x=>JSON.parse(JSON.stringify(x));
const clock=Date.parse('2030-01-02T10:55:00+09:00');
const rss=(guid,title,description)=>'<rss><channel><item><guid>'+guid+'</guid><title>'+title+'</title><description>'+description+'</description></item></channel></rss>';
const sources={
 weather:rss('weather-2030-01-02','☀️ 晴れ 11°/2° 💧0%','気温（熊谷）：最低 2℃ / 最高 11℃'),
 events:JSON.stringify({ok:true,upcoming:[
   {start:'2030-01-02T09:00:00+09:00',title:'past'},
   {start:'2030-01-02T12:00:00+09:00',title:'Lunch'},
   {start:'2030-01-03T12:00:00+09:00',title:'A very long meeting title that should be shortened'},
   {start:'2030-01-02T11:00:00+09:00',title:'Next'},
   {start:'2030-01-02T13:00:00+09:00',title:'Afternoon'},
   {start:'bad',title:'invalid'},null,{start:'2030-01-02T11:30:00+09:00',title:'  '},
   {start:'2030-01-05T12:00:00+09:00',title:'Fifth'}
 ]}),
 health:JSON.stringify({ok:true,stepsPreviousDay:9382,stepsAsOf:'2030-01-01',sleepMinutes:265,sleepAsOf:'2030-01-02'}),
 social:JSON.stringify({ok:true,followers:4569,followersDelta:-1}),
 reader:JSON.stringify({ok:true,snsUnreadBySns:{x:0,instagram:6,threads:2}}),
 asset:rss('asset','Asset','純資産 ¥100,000 / 前日比 +¥200（+0.2%）')
};
function harness(){
 const state={props:{WIDGET_FEED_TOKEN:'private',WIDGET_FEED_FILE_ID:'feed',URLFETCH_STATS_TOKEN:'stats'},cache:new Map(),batches:0,count:0,reads:0,released:0,locked:true,source:{...sources},now:clock};
 for(const name of Object.keys(sources)){state.props[name.toUpperCase()+'_GAS_URL']='https://script.google.com/macros/s/'+name+'/exec';state.props[name.toUpperCase()+'_GAS_TOKEN']='secret '+name}
 const props={getProperty:k=>state.props[k]??null,setProperty(k,v){if(state.meterError)throw Error('meter');state.props[k]=v},getProperties:()=>({...state.props}),deleteProperty:k=>delete state.props[k]};
 class MockDate extends Date {constructor(...args){super(...(args.length?args:[state.now]))}static now(){return state.now}}
 const ctx=vm.createContext({
   Date:MockDate,
   ContentService:{MimeType:{JSON:'application/json'},createTextOutput(body){return {setMimeType(){return{body}}}}},
   PropertiesService:{getScriptProperties(){return props}},
   DriveApp:{getFileById(){state.reads++;return{getBlob(){return{getDataAsString(){return JSON.stringify(state.feed)}}}}}},
   CacheService:{getScriptCache(){if(state.cacheError)throw Error('cache');return {get(key){if(state.afterLock){const value=state.afterLock;state.afterLock=null;return value}return state.cache.get(key)??null},put(key,v,ttl){assert.equal(ttl,900);state.cache.set(key,v)}}}},
   Utilities:{DigestAlgorithm:{SHA_256:'sha256'},formatDate(date,zone,format){assert.equal(zone,'America/Los_Angeles');assert.equal(format,'yyyy-MM-dd');return '2030-01-01'},computeDigest(algorithm,value){return createHash(algorithm).update(value).digest()},base64EncodeWebSafe(value){return value.toString('base64url')}},
   LockService:{getScriptLock(){return {tryLock(){if(state.concurrent)state.afterLock=JSON.stringify({asOf:state.now,weather:null,events:null,health:null,social:null,asset:null});return state.locked},releaseLock(){state.released++}}}},
   UrlFetchApp:{fetchAll(reqs){state.batches++;state.count+=reqs.length;if(state.fetchError)throw Error('network');return reqs.map(r=>{
     const u=new URL(r.url),name=u.pathname.split('/')[3];assert.equal(u.searchParams.get('token'),'secret '+name);assert.equal(r.muteHttpExceptions,true);assert.equal(u.searchParams.get('action'),name==='weather'?'rss':name==='asset'?'dashboard_rss':'statusboard_summary');
     return {getResponseCode(){return state.badStatus===name?403:200},getContentText(){if(state.badRead===name)throw Error('read');return state.source[name]}};
   });}}
 });
 vm.runInContext(code,ctx,{filename:path});
 const get=parameter=>JSON.parse(ctx.doGet({parameter}).body);
 const sample=get({});
 const ids=vm.runInContext('DASHBOARD_FIELDS',ctx);
 state.feed=copy(sample);
 state.feed.slots[0].board.objects=ids.map(id=>({id,type:id==='weather-icon'?'image':'text',text:'previous',src:'data:image/png;base64,abc',x:30,y:30,w:240,h:30,color:'#ffffff'}));
 const personal=()=>get({token:'private'});
 const value=(feed,id)=>feed.slots.find(x=>x.type==='board').board.objects.find(x=>x.id===id).text;
 return {state,ctx,get,sample,personal,value,props};
}
test('real authenticated dashboard uses all 6 legacy sources, exact existing RSS unread counts, future schedule and preserved launchers',()=>{
 const {state,ctx,get,sample,personal,value}=harness();
 assert.deepEqual(get({}),sample);assert.deepEqual(get({token:'invalid'}),{ok:false,error:'unauthorized'});
 assert.equal(state.batches,0);assert.equal(state.reads,0);
 state.feed.slots[0].url='shortcuts://run-shortcut?name=Demo';
 const feed=personal();
 for(const [id,v] of Object.entries({'date':'1/2','updated':'10:55 更新','weather-primary-value':'11°','weather-condition':'晴','weather-secondary-0-value':'降水 0%','health-primary-label':'昨日の歩数','health-primary-value':'9,382','health-secondary-0-label':'推定睡眠 1/2','health-secondary-0-value':'4h 25m','social-primary-label':'フォロワー −1','social-primary-value':'4,569','social-secondary-0-value':'+0.2%','sns-title':'SNS コメント','sns-row-0-col-0':'0','sns-row-0-col-1':'6','sns-row-0-col-2':'2','agenda-row-0-col-0':'11:00','agenda-row-0-col-1':'Next','agenda-row-1-col-1':'Lunch','agenda-row-2-col-1':'Afternoon','agenda-row-3-col-0':'1/3 12:00'}))assert.equal(value(feed,id),v,id);
 assert.ok(value(feed,'agenda-row-3-col-1').endsWith('…'));
 assert.deepEqual(feed.slots[1].launchers,state.feed.slots[1].launchers);assert.equal(state.batches,1);assert.equal(state.count,6);assert.equal(state.released,1);
 // The board slot tap url from the Drive file survives the refresh.
 assert.equal(feed.slots[0].url,state.feed.slots[0].url);
 const icon=feed.slots[0].board.objects.find(o=>o.id==='weather-icon').src;
 assert.equal(icon,vm.runInContext('DASHBOARD_WEATHER_ICONS.sun',ctx));
 assert.deepEqual(personal(),feed);assert.equal(state.batches,1);
 assert.deepEqual(get({action:'urlfetch_stats',token:'stats'}),{ok:true,counts:{'2030-01-01':6}});
 state.now+=24*3600000;personal();assert.equal(state.batches,2);
});
test('partial data and failed requests never invent numbers, cache negative results, and distinguish previous day',()=>{
 const {state,ctx,personal,value}=harness();
 state.source.weather=rss('weather-2030-01-02','🌧️ くもり 夜 雨 💧70%','気温（熊谷）：最低 2℃ / 最高 8℃');
 state.source.events=JSON.stringify({ok:true,upcoming:[]});
 state.source.health=JSON.stringify({ok:true,stepsPreviousDay:0,stepsAsOf:'2030-01-01',sleepMinutes:0,sleepAsOf:'2030-01-01'});
 state.source.social=JSON.stringify({ok:true,followers:0,followersDelta:0});
 state.source.reader=JSON.stringify({ok:true,snsUnreadBySns:{x:0,instagram:null,threads:3}});
 state.source.asset=rss('asset','Asset','前日比 ±¥0（±0%）');
 let f=personal();
 assert.equal(value(f,'updated'),'10:55 一部取得');
 assert.equal(value(f,'weather-primary-value'),'8°');assert.equal(value(f,'weather-condition'),'曇夜雨');assert.equal(f.slots[0].board.objects.find(x=>x.id==='weather-icon').src,vm.runInContext('DASHBOARD_WEATHER_ICONS.rain',ctx));
 assert.equal(value(f,'agenda-row-0-col-1'),'予定なし');assert.equal(value(f,'agenda-row-1-col-1'),'');
 assert.equal(value(f,'health-primary-value'),'0');assert.equal(value(f,'health-secondary-0-value'),'0h 00m');
 assert.equal(value(f,'social-primary-label'),'フォロワー ±0');assert.equal(value(f,'social-secondary-0-value'),'±0%');
 assert.equal(value(f,'sns-row-0-col-1'),'—');assert.equal(value(f,'sns-row-0-col-2'),'3');
 state.cache.clear();state.badStatus='health';state.badRead='asset';state.source.social='not JSON';state.source.reader='{"ok":false}';state.source.events='{"ok":false}';state.source.weather=rss('other','text','');
 f=personal();assert.equal(value(f,'updated'),'10:55 取得失敗');assert.equal(value(f,'weather-condition'),'未取得');assert.equal(value(f,'health-primary-value'),'—');assert.equal(value(f,'agenda-row-0-col-1'),'予定未取得');assert.equal(value(f,'social-primary-value'),'—');assert.equal(value(f,'social-secondary-0-value'),'—');
 const n=state.batches;personal();assert.equal(state.batches,n);
});
test('fallbacks: hourly forecast, stale health dates, invalid field types, icons for snow/cloud/unknown',()=>{
 const {state,ctx,personal,value}=harness();
 state.source.weather=rss('weather-2030-01-02','☃️ 雪','0時 -2℃\n12時 1℃');
 state.source.health='{"stepsPreviousDay":1234,"stepsAsOf":"2029-12-31","sleepMinutes":60,"sleepAsOf":"unknown"}';
 state.source.social='{"followers":-2,"followersDelta":"4"}';
 state.source.reader='{"snsUnreadBySns":{"x":-1,"instagram":1,"threads":"2"}}';
 state.source.events='{"upcoming":null}';
 state.source.asset=rss('asset','Asset','no prior asset');
 let f=personal();assert.equal(value(f,'weather-primary-value'),'1°');assert.equal(value(f,'weather-secondary-0-value'),'—');
 assert.equal(f.slots[0].board.objects.find(x=>x.id==='weather-icon').src,vm.runInContext('DASHBOARD_WEATHER_ICONS.snow',ctx));
 assert.equal(value(f,'health-primary-label'),'歩数 12/31');assert.equal(value(f,'health-secondary-0-label'),'推定睡眠');
 assert.equal(value(f,'social-primary-value'),'—');assert.equal(value(f,'social-primary-label'),'フォロワー —');assert.equal(value(f,'sns-row-0-col-0'),'—');
 state.cache.clear();state.source.weather=rss('weather-2030-01-02','☁️ くもり ?°/?°','気温（熊谷）：最低 — / 最高 —');state.source.health='null';state.source.social='null';state.source.reader='null';state.source.asset='<rss></rss>';
 f=personal();assert.equal(value(f,'weather-primary-value'),'—');assert.equal(f.slots[0].board.objects.find(x=>x.id==='weather-icon').src,vm.runInContext('DASHBOARD_WEATHER_ICONS.cloud',ctx));
});
test('absent config, lock contention, cache outage, fetchAll outage and metering failure remain safe',()=>{
 const {state,personal,value}=harness();
 state.locked=false;assert.equal(value(personal(),'updated'),'取得待ち');assert.equal(state.batches,0);
 state.locked=true;state.concurrent=true;assert.equal(value(personal(),'updated'),'10:55 取得失敗');assert.equal(state.batches,0);
 state.concurrent=false;state.cacheError=true;assert.equal(value(personal(),'updated'),'取得待ち');
 state.cacheError=false;state.fetchError=true;assert.equal(value(personal(),'updated'),'10:55 取得失敗');assert.equal(state.batches,1);
 state.cache.clear();state.fetchError=false;state.meterError=true;assert.equal(value(personal(),'updated'),'10:55 取得失敗');assert.equal(state.batches,1);
 state.cache.clear();state.meterError=false;
 for(const name of Object.keys(sources))state.props[name.toUpperCase()+'_GAS_URL']='https://unrelated.invalid/exec';
 assert.equal(value(personal(),'updated'),'取得待ち');assert.equal(state.batches,1);
});
test('XML entity/CDATA text, malformed source and individual missing configuration',()=>{
 const {ctx,state,personal,value}=harness();
 const w=vm.runInContext(`weatherData_('<rss><item><guid>weather-2030-01-02</guid><title><![CDATA[☀️ 晴れ &amp; &lt;&gt; &quot; &#39; &apos;]]></title></item></rss>','2030-01-02')`,ctx);
 assert.ok(w.summary.includes('&'));
 const empty=vm.runInContext(`weatherData_('<rss><item><guid>weather-2030-01-02</guid><title>💧0%</title></item></rss>','2030-01-02')`,ctx);
 assert.equal(empty.summary,null);
 delete state.props.WEATHER_GAS_URL;delete state.props.HEALTH_GAS_TOKEN;
 state.source.events='{"upcoming":[{},{"title":1},{"title":"x","start":123}]}';
 state.source.asset=rss('asset','Asset','前日比 -¥100（-0.5%）');
 const f=personal();assert.equal(state.count,4);assert.equal(value(f,'social-secondary-0-value'),'−0.5%');
});

test('cached upcoming events are still filtered by current time',()=>{
 const {state,personal,value}=harness();
 personal();
 state.now+=10*60000;
 const f=personal();
 assert.equal(state.batches,1);
 assert.equal(value(f,'agenda-row-0-col-0'),'12:00');
});

test('slots form: board slot is updated wherever it sits, theme and icon-grid preserved, legacy top-level fields dropped',()=>{
  const {state,personal,value}=harness();
  state.feed.theme='system';
  state.feed.board={objects:[]};state.feed.boardUrl='https://example.com/';
  state.feed.launchers=[];state.feed.mode='grid';state.feed.columns=4;
  state.feed.slots.reverse();
  const feed=personal();
  assert.equal(value(feed,'updated'),'10:55 更新');
  assert.equal(feed.theme,'system');
  assert.equal(feed.slots[0].type,'icon-grid');
  assert.equal(feed.slots[0].launchers.length,16);
  assert.deepEqual(feed.slots[0].launchers,state.feed.slots[0].launchers);
  for(const key of ['board','boardUrl','launchers','mode','columns'])assert.equal(feed[key],undefined,key);
});
