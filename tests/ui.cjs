const fs=require("fs"),vm=require("vm"),assert=require("node:assert/strict");
const src=fs.readFileSync("MSN-Weather.js","utf8").replace('const OSM_SEARCH="";','const OSM_SEARCH="https://nominatim.openstreetmap.org/search";').replace(/await main\(\);\s*$/,"");
let now=Date.parse("2026-12-18T03:53:00Z");
class Clock extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
const FM={documentsDirectory:()=>"/mock",joinPath:(a,b)=>a+"/"+b,fileExists:()=>false};
const x=new Function("FileManager","Date",src+"\nreturn {parseMSN,detailHTML,snapshotUI,rainState,mapURL,alertTone,weatherTheme,displayPlace,cityState}")( {local:()=>FM},Clock);
const p={lat:39.9042,lon:116.4074,mode:"固定"},d=x.parseMSN(fs.readFileSync("v3-probes/live.html","utf8"),p,now);
const n=d.nowcast,make=rates=>({...d,nowcast:{...n,rates}});
assert.equal(x.rainState(make(Array(49).fill(0)),now).kind,"dry");
assert.equal(x.rainState(make(Array(49).fill(null)),now).kind,"missing");
assert.equal(x.rainState(make([0,0,...Array(47).fill(0).map((v,i)=>i===6?null:v)]),now).kind,"partial");
assert.equal(x.rainState(make(Array(49).fill(1)),now).kind,"rain");
assert.equal(x.rainState(d,now+21*60000).kind,"expired");
assert.equal(x.rainState({...d,nowcast:null},now).kind,"missing");
const dry=x.snapshotUI(p,{data:make(Array(49).fill(0)),cached:false});
assert(!dry.html.includes('id="nowChart"'));assert(dry.html.includes("预测时段暂无降水"));
assert(x.mapURL(p,{map:""}).includes("in-39.9042,116.4074"));assert(x.alertTone(d.alerts[0])==="blue");
console.log("PASS 6 precipitation states, zero chart omitted, coordinate map fallback, blue warning");
const html=x.detailHTML(p,{data:d,cached:false});const code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
class E{setAttribute(k,v){this[k]=v;}constructor(){this.children=[];this.dataset={};this.style={setProperty(){}};this.hidden=false;this.value="temp";this.textContent="";this.classList={add(){},toggle(){}}}append(...a){this.children.push(...a)}replaceChildren(...a){this.children=[...a]}querySelectorAll(){return this.children}scrollIntoView(){}closest(){return this}}
const ids=["weatherPage","settingsPage","metric","dates","dayStatus","hourValue","hourList","summary","officialDay","dayRows","nowChart","nowAxis","nowValue","cacheAmount","cacheFill","cacheCount","jsStatus","refreshStatus","cacheStatus","confirmClear","rain","days","detail"];
ids.push("citiesPage","cityList","dots","cityCaption","saveCurrent","animationToggle","appStatus","searchStatus","candidates","cityQuery","sky","skyCanvas","settingsMap","diagText","historyText");
const timers=[];const els=Object.fromEntries(ids.map(x=>[x,new E()]));const ev={};const context={document:{getElementById:id=>els[id],createElement:()=>new E(),addEventListener:(t,f)=>ev[t]=f},window:null,setTimeout:(cb,ms)=>{timers.push({cb,ms});return timers.length},console,Date:Clock,scrollY:0,scrollTo(){}};
context.window=context;vm.createContext(context);vm.runInContext(code,context);
const click=(act,fields={})=>ev.click({target:{closest:()=>({dataset:{action:act,...fields}})}});
assert.equal(els.dates.children.length,10);assert(els.hourList.children.length>0);assert.equal(els.dayRows.children.length,10);
els.metric.value="rain";els.metric.id="metric";ev.change({target:els.metric});assert(els.hourValue.textContent.includes("mm"));
click("date",{date:d.days[5].date});let q=context.take();assert.equal(q.type,"day");assert.equal(q.date,d.days[5].date);
let day=x.parseMSN(fs.readFileSync("v3-probes/day6.html","utf8"),p,now,true);
context.receive({type:"day",id:q.id,key:q.key,date:q.date,hours:day.hours.filter(h=>h.date===q.date)});assert.equal(els.hourList.children.length,24);
click("hour",{hour:String(day.hours.filter(h=>h.date===q.date)[2].ts)});assert(els.hourValue.textContent.includes("mm"));
for(let i=0;i<3;i++){click("settings");assert.equal(els.settingsPage.hidden,false);q=context.take();assert.equal(q.type,"cacheInfo");context.receive({type:"cacheInfo",id:q.id,key:q.key,cache:{count:3,mb:0.1,limit:20}});click("askClear");assert.equal(els.confirmClear.hidden,false);click("cancelClear");assert.equal(els.confirmClear.hidden,true);click("back");assert.equal(els.weatherPage.hidden,false);}
click("settings");q=context.take();context.receive({type:"cacheInfo",id:q.id,key:q.key,cache:{count:1,mb:.1,limit:20}});click("askClear");click("clear");q=context.take();assert.equal(q.type,"clear");context.receive({type:"clear",id:q.id,key:q.key,cache:{count:0,mb:0,limit:20},message:"已清理"});assert(els.cacheAmount.textContent.startsWith("0.00"));click("back");
for(let i=0;i<2;i++){click("refresh");click("refresh");q=context.take();assert.equal(q.type,"refresh");assert.equal(context.take().id,q.id);context.receive({type:"refresh",id:q.id,key:q.key,snapshot:x.snapshotUI(p,{data:d,cached:false}),cached:false});assert.equal(els.refreshStatus.textContent,"已更新");}
assert(html.includes("max(53px,calc(env(safe-area-inset-top) + 6px))"));
console.log("PASS DOM mock: date, metric, 24 rows, hour tap, settings open/back ×3, clear inline, repeated refresh/dedup, safe-area rule");

const fav={lat:35.68,lon:139.69,label:"东京",shortName:"东京",mode:"收藏"};const prefs={animation:false,cities:[fav]};
assert.equal(x.displayPlace({...p,shortName:"39.9042, 116.4074"},d),d.label);
const city=x.cityState(p,{data:d},prefs);assert.equal(city.cities[0].id,"gps");assert.equal(city.cities[1].name,"东京");
for(const [cap,kind] of [["晴","clear"],["多云","cloud"],["阴","overcast"],["小雨","rain"],["雪","snow"],["雷阵雨","thunder"],["雾","fog"],["","unknown"]])assert.equal(x.weatherTheme({...d,current:{...d.current,cap}}).kind,kind);
assert.notDeepEqual(x.weatherTheme(d,Date.parse("2026-12-18T04:00:00Z")).colors,x.weatherTheme(d,Date.parse("2026-12-18T15:00:00Z")).colors);
const offline=x.snapshotUI(fav,{data:null,error:"网络错误",cached:false},"overview",prefs);assert(offline.html.includes("天气暂不可用"));assert(!offline.days.length);assert.equal(offline.theme.kind,"unknown");assert(!offline.html.includes("1970"));
click("cities");assert.equal(els.citiesPage.hidden,false);els.cityQuery.value="东京";ev.submit({target:{id:"citySearch"},preventDefault(){}});q=context.take();assert.equal(q.type,"searchCity");context.receive({type:q.type,id:q.id,key:q.key,token:2,candidates:[fav]});assert.equal(els.candidates.children.length,1);
click("addCandidate",{city:"0",token:"2"});q=context.take();assert.equal(q.index,0);context.receive({type:q.type,id:q.id,key:q.key,city});assert.equal(els.dots.children.length,3);assert.equal(els.cityList.children.length,3);
click("switchCity",{city:city.cities[1].id});q=context.take();assert.equal(q.type,"switchCity");click("refresh");assert.equal(context.take().id,q.id);context.receive({type:q.type,id:q.id,key:q.key,snapshot:offline});assert.equal(els.weatherPage.hidden,false);assert.equal(els.settingsMap.href,offline.map);assert.equal(els.cityList.children[1].children[0].children[0].textContent,"✓ 东京");assert(els.hourList.children[0].textContent.includes("MSN"));
click("cities");click("moveUp",{city:city.cities[1].id});q=context.take();assert.equal(q.type,"moveCity");assert.equal(q.delta,-1);context.receive({type:q.type,id:q.id,key:q.key,city:offline.city});click("removeCity",{city:city.cities[1].id});q=context.take();assert.equal(q.type,"removeCity");context.receive({type:q.type,id:q.id,key:q.key,city:offline.city});click("back");
ev.touchstart({touches:[{clientX:100,clientY:100}],target:{closest:()=>null}});ev.touchend({changedTouches:[{clientX:190,clientY:105}]});q=context.take();assert.equal(q.city,"gps");context.receive({type:q.type,id:q.id,key:q.key,error:"定位不可用"});
click("settings");q=context.take();context.receive({type:q.type,id:q.id,key:q.key,cache:{count:0,mb:0,limit:20}});click("animation");q=context.take();assert.equal(q.enabled,true);context.receive({type:q.type,id:q.id,key:q.key,city:{...offline.city,animation:true}});assert(els.animationToggle.textContent.includes("开启"));click("back");
console.log("PASS city UI: search, select, switch, no data, move, delete, swipe, toggle; 8 themes, day/night, label and missing snapshot");
let nextFrame=0,frames=new Map(),clears=0,draws=0;
context.requestAnimationFrame=cb=>{frames.set(++nextFrame,cb);return nextFrame;};
context.cancelAnimationFrame=id=>frames.delete(id);
els.skyCanvas.getContext=()=>({clearRect(){clears++},beginPath(){},moveTo(){},lineTo(){},stroke(){draws++},fill(){draws++},arc(){},fillRect(){draws++}});
vm.runInContext('data.theme={kind:"rain",night:false,colors:["#111111","#222222","#333333"]}; data.city.animation=true; paintSky();',context);
assert.equal(frames.size,1);let frame=[...frames.entries()][0];frames.delete(frame[0]);frame[1](100);assert(draws>0);assert.equal(frames.size,0);assert.equal(timers.at(-1).ms,135);timers.at(-1).cb();assert.equal(frames.size,1);
vm.runInContext('data.city.animation=false; paintSky();',context);assert.equal(frames.size,0);assert(clears>0);assert.equal(els.sky.dataset.animate,"false");
vm.runInContext('data.city.animation=true; document.hidden=true; paintSky();',context);assert.equal(frames.size,0);
context.document.hidden=false;context.matchMedia=()=>({matches:true});vm.runInContext('paintSky()',context);assert.equal(frames.size,0);
console.log("PASS Canvas mock: draw, single frame loop, disable, hidden and reduced-motion");

// Foreground timeout must release lock, remove queue entry, and never apply late snapshot.
click("refresh");const old=context.take();const oldTimers=timers.slice();now+=39000;oldTimers.forEach(t=>{if(t.ms===38000)t.cb()});
assert.equal(context.take(),null);assert(els.refreshStatus.textContent.includes("超时"));
click("refresh");const retry=context.take();assert(retry.id>old.id);
assert.equal(context.receive({id:old.id,key:old.key,type:"refresh",snapshot:x.snapshotUI(p,{data:d,cached:false})}),"expired");
assert.equal(context.take().id,retry.id);
const snapshot=x.snapshotUI(p,{data:d,cached:false});
assert.equal(context.receive({id:retry.id,key:retry.key,type:"refresh",snapshot,cached:false}),"applied");
assert.equal(context.receive({id:retry.id,key:retry.key,type:"refresh",snapshot,cached:false}),"applied");
assert.equal(context.take(),null);
click("settings");q=context.take();context.receive({id:q.id,key:q.key,type:q.type,cache:{count:0,mb:0,limit:20}});
click("relocate");q=context.take();assert.equal(q.type,"relocate");context.receive({id:q.id,key:q.key,type:q.type,error:"GPS 超时"});
click("relocate");q=context.take();assert.equal(q.type,"relocate");context.receive({id:q.id,key:q.key,type:q.type,snapshot});
assert.equal(context.take(),null);
assert(html.includes("height:48px"));assert(!html.includes('id="cityCaption"'));
console.log("PASS frontend timeout lock release, retry, stale response rejection, duplicate ACK, manual relocation and compact navbar");

assert(!src.includes("header:before"));assert(src.includes("touch-action:manipulation"));let blocked=false;ev.dblclick({cancelable:true,target:{closest:()=>null},preventDefault(){blocked=true}});assert(blocked);console.log("PASS seam removal, double tap fallback and animation throttle");