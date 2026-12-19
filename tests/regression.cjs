const fs=require("fs"),assert=require("node:assert/strict"),vm=require("vm"),crypto=require("crypto");
const source=fs.readFileSync("MSN-Weather.js","utf8").replace('const OSM_SEARCH="";','const OSM_SEARCH="https://nominatim.openstreetmap.org/search";').replace(/await main\(\);\s*$/,"");
let now=Date.parse("2026-12-18T03:53:00Z");
class Clock extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
const files=new Map(),requests=[];
const FM={documentsDirectory:()=>"/mock",joinPath:(a,b)=>a+"/"+b,fileExists:p=>files.has(p),createDirectory:p=>files.set(p,{dir:true}),writeString:(p,s)=>files.set(p,{s,at:now}),readString:p=>{if(!files.has(p))throw Error("missing");return files.get(p).s},listContents:p=>[...files.keys()].filter(k=>k.startsWith(p+"/")).map(k=>k.slice(p.length+1)),fileSize:p=>Buffer.byteLength(files.get(p).s||"")/1000,modificationDate:p=>new Date(files.get(p).at||0),move:(a,b)=>{files.set(b,files.get(a));files.delete(a)},remove:p=>files.delete(p)};
class Node{constructor(){this.children=[]}addStack(){const a=new Node();this.children.push(a);return a}addText(s){assert.equal(typeof s,"string");const a=new Node();a.value=s;this.children.push(a);return a}addImage(){return new Node()}addSpacer(){}centerAlignContent(){}centerAlignText(){}layoutHorizontally(){}layoutVertically(){}setPadding(){}}
class Request{constructor(u){this.u=u;requests.push(u);this.response={statusCode:200}}async loadString(){if(fail)throw Error("offline");if(shell&&!this.u.includes("in-"))return "<html>MSN shell</html>";if(this.u.includes("in-")&&!this.u.includes("loc=")){const q=decodeURIComponent(this.u.split("in-")[1].split("?")[0]);const a="msn2_"+q+".data",b="msn_"+q+".data";return fs.readFileSync(fs.existsSync(a)?a:b,"utf8")}const day=new URL(this.u).searchParams.get("day");return fs.readFileSync(day?"v3-probes/day"+day+".html":"v3-probes/live.html","utf8")}async loadJSON(){const q=new URL(this.u).searchParams.get("q");const a="osm2_"+q+".data",b="osm_"+q+".data";return JSON.parse(fs.readFileSync(fs.existsSync(a)?a:b,"utf8"))}}
let fail=false,shell=false;
class Alert{constructor(){this.a=[]}addAction(s){this.a.push(s)}addCancelAction(){}async presentSheet(){return 1}}
const args={queryParameters:{},widgetParameter:""};
const Timer={schedule(ms,r,cb){const id=setTimeout(cb,Math.min(ms,100));return {invalidate(){clearTimeout(id)}}}};
const mock={Timer,FileManager:{local:()=>FM},Request,Alert,args,config:{runsInWidget:true},Script:{name:()=>"MSN-Weather-V3.0"},Date:Clock,ListWidget:Node,LinearGradient:class{},Color:class{},Point:class{},Size:class{},Rect:class{},DrawContext:class{setFillColor(){}fillRect(){}getImage(){return {}}},Font:{systemFont:()=>0,semiboldSystemFont:()=>0},SFSymbol:{named:()=>({image:0,applyFont(){}})}};
const f=new Function(...Object.keys(mock),source+"\nreturn {parseMSN,rawState,render,detailHTML,options,resolvePlace,cacheFile,weather,dayHours,activeAlerts,freshNowcast,validSnapshot,writeBounded,cacheEntries,chooseLocation,safeMSN,DIR,sharedWeather,publishVersion,diagnosticReport,historyEntries,readings,pastPanel,localLink};");
const x=f(...Object.values(mock));let passed=0;
function ok(label){passed++;console.log("PASS",label)}
(async()=>{
 const p={lat:39.9042,lon:116.4074,mode:"固定"},html=fs.readFileSync("v3-probes/live.html","utf8"),d=x.parseMSN(html,p,now);
 assert.equal(d.days.length,10);assert.equal(d.hours.length,25);assert.equal(d.current.temp,6);assert.equal(d.alerts[0].title,"暴雪 - 蓝色预警");assert(d.map.includes("maps/precipitation"));ok("synthetic MSN schema: location, 10 days, 25 hours, alert and map");
 assert.equal(x.activeAlerts(d).length,1);assert.equal(x.activeAlerts(d,now+61*60000).length,0);assert(x.freshNowcast(d));assert.equal(x.freshNowcast(d,now+21*60000),null);ok("nowcast/alert age gates");
 assert.throws(()=>x.parseMSN(html,{lat:40,lon:116},now),/地点/);assert.throws(()=>x.parseMSN("<html>",p,now),/JSON/);assert.equal(x.safeMSN("https://example.org/weather"),"");ok("wrong location, missing structure, non-MSN URL rejected");
 for(const name of ["examplecity","shanghai","beijing","tokyo"]){const h=fs.readFileSync("mobile-research/"+name+"_mobile.html","utf8"),r=x.rawState(h),l=r.currentLocation,s=x.parseMSN(h,{lat:+l.latitude,lon:+l.longitude},Date.parse(r.lastUpdated));assert.equal(s.days.length,10);assert.equal(s.hours.length,25);assert(s.nowcast.rates.length>0);}
 ok("4 synthetic regions decoded");
 for(let i=1;i<=10;i++){const h=fs.readFileSync("v3-probes/day"+i+".html","utf8"),raw=x.rawState(h),s=x.parseMSN(h,p,Date.parse(raw.lastUpdated),true),hours=s.hours.filter(h=>h.date===d.days[i-1].date);assert(hours.length===(i===1?13:24)||i===1&&hours.length>0);}
 ok("all 10 daily responses and selected local dates");
 for(const family of ["small","medium","large"])for(const view of ["overview","rain","days","detail"])for(const cached of [false,true]){const w=x.render(p,{data:d,cached},family,view);assert(w.children.length>0);assert(w.url.startsWith("scriptable:///run/"))}
 ok("24 native widget render combinations (mock)");
 const h=x.detailHTML(p,{data:d,cached:false},"rain");const script=h.match(/<script>([\s\S]*?)<\/script>/)[1];new vm.Script(script);assert(h.includes("暴雪 - 蓝色预警"));assert(h.includes("短时降水"));ok("detail HTML and embedded JavaScript syntax");
 const poison={...d,life:[{name:"<script>alert(1)</script>",status:"<img onerror=x>",summary:"&"}]};assert(!x.detailHTML(p,{data:poison,cached:false}).includes("<script>alert(1)</script>"));ok("escaped server text");
 args.widgetParameter="place=示例镇;view=rain";assert.equal(x.options().place,"示例镇");assert.equal(x.options().view,"rain");args.widgetParameter="fixed";assert.equal((await x.chooseLocation()).lat,39.9042);args.widgetParameter="39.9042,116.4074";assert.equal((await x.chooseLocation()).lon,116.4074);ok("parameter forms and fixed/coordinate mode");
 let place=await x.resolvePlace("示例镇");assert.equal(place.geoSource,"OSM");let count=requests.length;assert.deepEqual(await x.resolvePlace("示例镇"),place);assert.equal(requests.length,count);await assert.rejects(()=>x.resolvePlace("同名镇"),/多个同名/);const chosen=await x.resolvePlace("同名镇",true);assert.notEqual(x.cacheFile(chosen),x.cacheFile(place));ok("town, cached alias, ambiguity selection and independent keys");
 const first=await x.weather(p,false,"entry");assert(first.data);assert.equal(d.past.length,2);assert.equal(d.past[0].temp,5);assert.equal(d.past[0].rain,null);assert.equal(x.readings(p,{}).length,3);assert.equal(x.readings({lat:10,lon:20},{}).length,0);assert(x.pastPanel(p,d).includes("未提供"));assert(x.pastPanel(p,{...d,past:[{...d.past[0],rain:0}]}).includes("0 mm"));now+=25*3600000;assert.equal(x.readings(p,d).length,0);now-=25*3600000;ok("history sample/retention/isolation/zero/missing");
 let calls=requests.length;now+=30000;assert((await x.weather(p,false,"entry")).skipped);assert.equal(requests.length,calls);
 await x.weather(p,true,"manual");assert(requests.length>calls);calls=requests.length;
 now+=61000;await x.weather(p,false,"entry");assert(requests.length>calls);calls=requests.length;
 const newest=x.sharedWeather(p),older={...newest,observed:newest.observed-60000,fetchedAt:now+1000};
 const rejected=x.publishVersion(x.cacheFile(p),older,r=>x.validSnapshot(r,p));assert(rejected.older);assert.equal(x.sharedWeather(p).observed,newest.observed);
 const newer={...newest,observed:newest.observed+60000,fetchedAt:now};x.publishVersion(x.cacheFile(p),newer,r=>x.validSnapshot(r,p));assert.equal(x.sharedWeather(p).observed,newer.observed);x.publishVersion(x.cacheFile(p),newest,r=>x.validSnapshot(r,p));assert.equal(x.sharedWeather(p).observed,newer.observed);
 const diagnostic=JSON.parse(x.diagnosticReport(p));assert(diagnostic.history.some(h=>h.reason==="entry"));assert(diagnostic.history.some(h=>h.reason==="manual"));assert(!JSON.stringify(diagnostic).includes("116.4074"));assert.equal(diagnostic.refreshMinutes,15);
 assert(x.localLink({...p,mode:"定位"}).includes("widget=1&lat="));
 for(const e of x.cacheEntries())FM.remove(e.path);
 ok("entry dedup 60s, force bypass, newest observation wins, shared history privacy and 15-min recommendation");
 const r=await x.weather(p);assert.equal(r.cached,false);count=requests.length;assert.equal((await x.weather(p)).cached,true);assert.equal(requests.length,count);assert.equal((await x.dayHours(p,d.days[2])).hours.length,24);shell=true;assert.equal((await x.weather(p,true)).cached,false);shell=false;ok("HTTP 200 shell -> verified same-place daily link on manual refresh");now+=31*60000;fail=true;assert.equal((await x.weather(p)).cached,true);assert.equal((await x.weather(p)).cached,true);now+=13*3600000;await assert.rejects(()=>x.weather(p));ok("live/cached path, selected-day fetch, offline expiry and backoff");
 now=Date.parse("2026-12-18T03:53:00Z");for(let i=0;i<15;i++){now++;x.writeBounded(x.DIR+"/day-test-"+i+".json",{v:"x".repeat(500000)});}
 assert(x.cacheEntries().reduce((a,e)=>a+e.kb,0)<=20000);for(let i=0;i<9;i++){now++;x.writeBounded(x.DIR+"/day-stress-"+i+".json",{v:"x".repeat(2500000)});}assert(x.cacheEntries().reduce((a,e)=>a+e.kb,0)<=20000);ok("cache quota stress");
 console.log("TOTAL",passed,"groups passed; Scriptable mock, not iPhone execution.");
})().catch(e=>{console.error(e);process.exit(1)})
