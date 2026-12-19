const fs=require("fs"),assert=require("node:assert/strict");
const source=fs.readFileSync("MSN-Weather.js","utf8").replace('const OSM_SEARCH="";','const OSM_SEARCH="https://nominatim.openstreetmap.org/search";').replace(/await main\(\);\s*$/,"");
let now=Date.parse("2026-12-18T03:53:00Z");
class Clock extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
const files=new Map(),durations=[],requests=[];
const FM={documentsDirectory:()=>"/mock",joinPath:(a,b)=>a+"/"+b,fileExists:p=>files.has(p),createDirectory:p=>files.set(p,{dir:true}),writeString:(p,s)=>files.set(p,{s,at:now}),readString:p=>{if(!files.has(p))throw Error("missing");return files.get(p).s},listContents:p=>[...files.keys()].filter(k=>k.startsWith(p+"/")).map(k=>k.slice(p.length+1)),fileSize:p=>Buffer.byteLength(files.get(p).s||"")/1000,modificationDate:p=>new Date(files.get(p).at||0),move:(a,b)=>{files.set(b,files.get(a));files.delete(a)},remove:p=>files.delete(p)};
const Timer={schedule(ms,repeat,cb){durations.push(ms);const t=setTimeout(cb,3);return{invalidate(){clearTimeout(t)}}}};
let gpsMode="success",gpsCalls=0,late,network="success",lateWeather;
const Location={setAccuracyToKilometer(){},setAccuracyToHundredMeters(){},current(){gpsCalls++;if(gpsMode==="denied")return Promise.reject(Error("permission denied"));if(gpsMode==="hang")return new Promise(r=>late=r);return Promise.resolve(gpsMode==="invalid"?{latitude:999,longitude:0}:{latitude:39.9042,longitude:116.4074,horizontalAccuracy:55});}};
class Request{constructor(u){requests.push(u);this.u=u;this.response={statusCode:200}}loadString(){if(network==="hang")return new Promise(r=>lateWeather=r);if(network==="error")return Promise.reject(Error("offline"));const day=new URL(this.u).searchParams.get("day");return Promise.resolve(fs.readFileSync(day?"v3-probes/day"+day+".html":"v3-probes/live.html","utf8"));}}
const config={runsInWidget:true};
const mock={FileManager:{local:()=>FM},Timer,Location,Request,config,Date:Clock};
const x=new Function(...Object.keys(mock),source+"\nreturn {locateGPS,lastLocation,locationStatus,weather,diagnostics,cacheEntries,cacheFile,LOC_PATH};")(...Object.values(mock));
(async()=>{
 gpsMode="denied";let g=await x.locateGPS();assert.equal(g.locationState,"default");assert.equal(x.lastLocation(),null);
 gpsMode="success";g=await x.locateGPS(true);assert.equal(g.locationState,"fresh");assert.equal(g.accuracy,55);assert.equal(x.lastLocation().lat,39.9042);assert(durations.includes(15000));
 const before=gpsCalls;g=await x.locateGPS();assert.equal(g.locationState,"recent");assert.equal(gpsCalls,before);
 const result=await x.weather(g,true);assert(result.data);assert.equal(gpsCalls,before);assert(x.lastLocation().label.includes("北京"));
 now+=16*60000;gpsMode="hang";g=await x.locateGPS();assert.equal(g.locationState,"history");assert(durations.includes(5000));const record=x.lastLocation();late({latitude:39,longitude:116});await Promise.resolve();assert.deepEqual(x.lastLocation(),record);
 gpsMode="invalid";g=await x.locateGPS(true);assert.equal(g.locationState,"history");assert.deepEqual(x.lastLocation(),record);
 gpsMode="denied";g=await x.locateGPS(true);assert.equal(g.locationState,"history");assert(x.locationStatus(g).includes("定位暂不可用"));assert.deepEqual(x.lastLocation(),record);
 for(const entry of x.cacheEntries())FM.remove(entry.path);assert.deepEqual(x.lastLocation(),record);
 config.runsInWidget=false;gpsMode="hang";await x.locateGPS();assert(durations.includes(10000));
 console.log("PASS GPS permission denied, explicit success, recent reuse, timeout to history, invalid coordinate, late GPS ignored, persistent cache isolation");
 // no cache and hanging weather: reject at deadline; late response cannot create cache
 network="hang";await assert.rejects(()=>x.weather(g,true),/MSN 请求超时/);assert(durations.includes(12000));assert.equal(FM.fileExists(x.cacheFile(g)),false);
 lateWeather(fs.readFileSync("v3-probes/live.html","utf8"));await Promise.resolve();assert.equal(FM.fileExists(x.cacheFile(g)),false);
 network="success";assert((await x.weather(g,true)).data);
 network="hang";const cached=await x.weather(g,true);assert(cached.cached);assert(cached.error.includes("超时"));
 network="error";assert((await x.weather(g,true)).cached);assert.equal(x.diagnostics(g).weather.status,"缓存回退");
 console.log("PASS MSN absolute timeout, late network ignored, retry success and same-place cache fallback");
})().catch(e=>{console.error(e);process.exit(1)});
