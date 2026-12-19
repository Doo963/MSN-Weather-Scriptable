// Public source snapshot: privacy-safe city example; public Nominatim disabled.
// MSN 天气 V3.2.4 · Scriptable 中文小组件
// 2026-12-19：采用 MSN 公共天气网页内嵌的 JSON，不使用第三方天气 API。
// Parameter 支持城市/区县/乡镇/街道名、英文、auto、fixed 或 纬度,经度。
const SETTINGS = {
  autoLocation: true,
  defaultLat: 39.9042,
  defaultLon: 116.4074,
  defaultName: "北京市",
  refreshMinutes: 15,
  cacheMB: 20,
  nowcastMinutes: 20,
  cacheHours: 12,
  previewSize: "medium" // small / medium / large
};

const PAGE = "https://www.msn.com/zh-cn/weather";
const FM = FileManager.local();
const DIR = FM.joinPath(FM.documentsDirectory(), "MSNWeatherV3");
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const COLOR = {
  bg1: "#102638", bg2: "#07141F", primary: "#F3F7FC",
  muted: "#A9BDCC", rain: "#83C7FF", accent: "#F9D08C", line: "#355269"
};

function numeric(v) {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(String(v).trim().replace(/[%°]$/, ""));
  return Number.isFinite(n) ? n : null;
}
function probability(v) {
  const n = numeric(v);
  return n !== null && n >= 0 && n <= 100 ? n : null;
}
function degrees(v) { return v === null || !Number.isFinite(v) ? "—" : Math.round(v) + "°"; }
function percent(v) { return v === null || !Number.isFinite(v) ? "—" : Math.round(v) + "%"; }
function pageURL(p) {
  return PAGE + "?lat=" + p.lat.toFixed(4) + "&lon=" + p.lon.toFixed(4) + "&weadegreetype=C";
}
function coordsValid(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
function distance(a,b) {
  const r = Math.PI/180;
  const dlat = (b.lat-a.lat)*r, dlon = (b.lon-a.lon)*r;
  const k = Math.sin(dlat/2)**2 + Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1,k)));
}
function timeout(p,ms,message="操作超时"){
  return new Promise((resolve,reject)=>{
    let settled=false,timer;
    const finish=(ok,v)=>{if(settled)return;settled=true;try{timer?.invalidate();}catch(e){}ok?resolve(v):reject(v);};
    timer=Timer.schedule(ms,false,()=>finish(false,new Error(message)));
    Promise.resolve(p).then(v=>finish(true,v),e=>finish(false,e));
  });
}
function errorText(e){return String(e?.message||e||"未知异常").replace(/https?:\/\/[^\s]+/gi,"[网络地址]").slice(0,180);}
const DIAG={gps:null,weather:null,bridge:{errors:0,last:"尚未连接"}};
function recordDiag(key,start,status,detail="",extra={}){
  DIAG[key]={status,ms:Math.max(0,Date.now()-start),at:Date.now(),detail:errorText(detail||"").replace("未知异常",""),...extra};
}
// V2：地点查询与天气查询相互独立。地点结果长期缓存，避免每次刷新重复地理编码。
const PLACE_DIR=FM.joinPath(FM.documentsDirectory(),"MSNWeatherV3");
const OSM_SEARCH=""; // 公共版默认禁用；仅在有权使用合规地理编码服务时配置
const PLACE_UA="MSNWeatherScriptablePersonal/2.0 (single-user manual place lookup)";
function keyName(s) {
  let h=2166136261;
  for(const ch of String(s)) { h^=ch.codePointAt(0);h=Math.imul(h,16777619); }
  return (h>>>0).toString(16);
}
function cleanQuery(q) { return String(q||"").normalize("NFKC").trim().replace(/\s+/g," "); }
function normalizeName(s) {
  return cleanQuery(s).toLowerCase().replace(/自治州|自治区|特别行政区|自治县|街道办事处|街道|地区|省|市|区|县|镇|乡/g,"").replace(/[\s,，、·.\-_/()（）]/g,"");
}
function placeCacheFile(q) { return FM.joinPath(PLACE_DIR,"place-"+keyName(q.toLowerCase())+".json"); }
function placeRead(q) {
  try {
    const path=placeCacheFile(q);
    if(!FM.fileExists(path))return null;
    const d=JSON.parse(FM.readString(path));
    if(d.query!==q.toLowerCase())return null;
    return d;
  } catch(e){return null;}
}
function placeSave(q,d) {
  try {
    if(!FM.fileExists(PLACE_DIR))FM.createDirectory(PLACE_DIR,true);
    writeBounded(placeCacheFile(q),{...d,query:q.toLowerCase(),updatedAt:Date.now()});
  } catch(e){ console.log("地名缓存写入失败："+e); }
}
function validPlace(p) {return p&&coordsValid(p.lat,p.lon)&&typeof p.label==="string"&&p.label.length>0;}
function labelFromMSN(l) {
  return l.displayName || [l.country,l.region,l.subRegion,l.locality,l.addressLine].filter(Boolean).join("，");
}
function matchesLabel(q, parts) {
  // 仅接受确实包含请求名称的地名，不把 MSN 按 IP 返回的默认城市当作查询结果。
  const n=normalizeName(q);
  if(!n)return false;
  const xs=parts.map(normalizeName).filter(Boolean);
  if(xs.includes(n))return true;
  return xs.join("").includes(n)||xs.slice().reverse().join("").includes(n);
}
function parseMSNPlace(html,q) {
  const m=html.match(/<script\b(?=[^>]*\bid=["']redux-data["'])[^>]*>([\s\S]*?)<\/script\s*>/i);
  if(!m)return null;
  const state=JSON.parse(m[1]);
  const raw=state.WeatherData&&state.WeatherData["_@STATE@_"];
  const l=raw&&raw.currentLocation;
  if(!l||l.isDetected||raw.fallbackedLocation||/business|poi/i.test(l.typeV6||""))return null;
  const fields=[l.country,l.region,l.subRegion,l.locality,l.addressLine,l.firstLine,l.secondLine,l.searchText,
    ...(labelFromMSN(l)||"").split(/[,，]/)];
  if(!matchesLabel(q,fields))return null;
  // 显式乡镇/街道名，拒绝只匹配上级市区或某个机构的结果。
  if(/(镇|乡|街道)$/.test(q)&&![l.firstLine,l.addressLine,l.locality].some(v=>v&&normalizeName(q).endsWith(normalizeName(v))&&/(镇|乡|街道)$/.test(v)))return null;
  const p={lat:numeric(l.latitude),lon:numeric(l.longitude),label:labelFromMSN(l),shortName:l.firstLine||l.locality||q,geoSource:"MSN"};
  return validPlace(p)?p:null;
}
function parseOSMPlaces(raw,q) {
  if(!Array.isArray(raw))throw new Error("地名服务没有返回列表");
  const out=[];
  for(const r of raw) {
    const category=r.category||r.class||"";
    if(category&&!["boundary","place","highway","landuse"].includes(category))continue;
    const label=String(r.display_name||"");
    const p={lat:numeric(r.lat),lon:numeric(r.lon),label,shortName:r.name||label.split(",")[0]||q,geoSource:"OSM"};
    if(!validPlace(p))continue;
    if(!matchesLabel(q,label.split(/[,，]/)))continue;
    if(/(镇|乡|街道)$/.test(q)&&!/(镇|乡|街道)$/.test(p.shortName))continue;
    if(/(市|区|县)$/.test(q)&&/[\u3400-\u9fff]/.test(p.shortName)&&!/(市|区|县)$/.test(p.shortName))continue;
    out.push(p);
  }
  return out;
}
async function getMSNPlace(q) {
  const lang=/[\u3400-\u9fff]/.test(q)?"zh-cn":"en-us";
  const u="https://www.msn.com/"+lang+"/weather/forecast/in-"+encodeURIComponent(q)+"?weadegreetype=C";
  const req=new Request(u);
  req.headers={"User-Agent":UA,"Accept-Language":lang==="zh-cn"?"zh-CN,zh;q=0.9":"en-US,en;q=0.9","Accept":"text/html,application/xhtml+xml"};
  req.timeoutInterval=8;
  const html=await timeout(req.loadString(),10000,"MSN 地点查询超时");
  if(!req.response||req.response.statusCode!==200)throw new Error("MSN 地点查询失败");
  return parseMSNPlace(html,q);
}
async function getOSMPlaces(q) {
  if(!OSM_SEARCH)return [];
  // 仅新输入的地点或用户在 App 内主动重选时查询，结果持久存储。
  // OpenStreetMap © contributors；不做自动补全、批量/定时地理编码。
  const lang=/[\u3400-\u9fff]/.test(q)?"zh-CN,zh,en":"en";
  const u=OSM_SEARCH+"?q="+encodeURIComponent(q)+"&format=jsonv2&addressdetails=1&limit=6&accept-language="+encodeURIComponent(lang);
  const req=new Request(u);
  req.headers={"User-Agent":PLACE_UA,"Accept":"application/json"};
  req.timeoutInterval=8;
  const json=await timeout(req.loadJSON(),10000,"OSM 地点查询超时");
  if(!req.response||req.response.statusCode!==200)throw new Error("OSM 地点查询失败");
  return parseOSMPlaces(json,q);
}
function mergePlaces(msn,osm,q) {
  const all=msn?[msn,...osm]:osm;
  const out=[];
  const radius=/(镇|乡|街道|路|村)$/.test(q)?3:15;
  for(const p of all)if(validPlace(p)&&!out.some(x=>distance(x,p)<radius&&
     (normalizeName(x.shortName)===normalizeName(p.shortName)||x.geoSource!==p.geoSource)))out.push(p);
  return out.slice(0,7);
}
function locationError(q,msg) {
  const e=new Error(msg);e.placeQuery=q;return e;
}
function scriptURL(q) {
  return "scriptable:///run/"+encodeURIComponent(Script.name())+"?place="+encodeURIComponent(q)+"&choose=1";
}
async function selectPlace(q,options) {
  const a=new Alert();
  a.title="选择「"+q+"」的位置";
  a.message="请核对省、市、区县。MSN 优先；OSM 仅用于地理编码。\n© OpenStreetMap contributors";
  options.forEach(p=>a.addAction(p.label+" · "+p.geoSource));
  a.addCancelAction("取消");
  const i=await a.presentSheet();
  if(i<0||!options[i])throw locationError(q,"未选择地点");
  return options[i];
}
async function resolvePlace(q,manual=false) {
  q=cleanQuery(q);
  if(!q||q.length>100)throw locationError(q,"请输入有效城市、区县或乡镇名称");
  const cached=placeRead(q);
  if(!manual&&cached&&(validPlace(cached.selected)||Date.now()-cached.updatedAt<3600000)) {
    if(validPlace(cached.selected))return {...cached.selected,mode:"地名",query:q};
    throw locationError(q,cached.error||"地点重名，点击组件选择");
  }
  let options=[],osmFailed=false;
  // 已有候选时直接重选，无需再次请求；仅在未找到或服务失败时由用户主动重查。
  if(manual&&cached&&Array.isArray(cached.candidates)&&cached.candidates.length&&!cached.osmFailed) {
    options=cached.candidates.filter(validPlace);
  } else {
    const msn=await getMSNPlace(q).catch(e=>{console.log("MSN 地名查询："+e);return null;});
    // 单个 MSN 命中不证明没有重名：短名/英文仍需核查候选。
    const qualified=msn&&/[省市].{1,}[区县镇乡街道]$/.test(q);
    const osm=qualified?[]:await getOSMPlaces(q).catch(e=>{osmFailed=true;console.log("OSM 地名查询："+e);return [];});
    options=mergePlaces(msn,osm,q);
    if(!options.length&&manual&&cached&&Array.isArray(cached.candidates))options=cached.candidates.filter(validPlace);
  }
  if(!options.length) {
    const msg=osmFailed?"地点搜索暂时失败，点击后重试":"未找到地点，请补充省市或区县";
    placeSave(q,{error:msg,candidates:[]});
    throw locationError(q,msg);
  }
  if(!manual&&options.length>1) {
    placeSave(q,{candidates:options,error:"发现多个同名地点，点击组件选择"});
    throw locationError(q,"发现多个同名地点，点击组件选择");
  }
  let chosen=options[0];
  if(manual) {
    try{chosen=await selectPlace(q,options);}
    catch(e){if(!cached||!validPlace(cached.selected))placeSave(q,{candidates:options,error:"尚未选择地点"});throw e;}
  }
  placeSave(q,{selected:chosen,candidates:options,osmFailed});
  return {...chosen,mode:"地名",query:q};
}
// 收藏、动画、最后成功定位独立于天气缓存；仅本机保存。
const PREFS_PATH=FM.joinPath(FM.documentsDirectory(),"MSNWeatherV32-settings.json");
const MAX_CITIES=20;
function coordinateLabel(s){return /^\s*-?\d+(?:\.\d+)?\s*[,，]\s*-?\d+(?:\.\d+)?\s*$/.test(String(s||""));}
function displayPlace(p,d){const n=String(p.shortName||"").trim();return n&&!coordinateLabel(n)&&!/^指定(坐标|位置)/.test(n)?n:(d?.label&&!coordinateLabel(d.label)?d.label:p.label&&!coordinateLabel(p.label)?p.label:"指定位置");}
function gpsSlot(p){return /^定位/.test(p.mode||"");}
function cityID(p){return gpsSlot(p)?"gps":placeKey(p);}
function loadPrefs(){
  const r=readJSON(PREFS_PATH),out={animation:r?.animation!==false,cities:[]};
  for(const p of Array.isArray(r?.cities)?r.cities:[]){
    if(validPlace(p)&&!out.cities.some(x=>placeKey(x)===placeKey(p))&&out.cities.length<MAX_CITIES)out.cities.push(cityRecord(p));
  }
  return out;
}
function cityRecord(p){return {lat:p.lat,lon:p.lon,label:String(p.label||"指定位置").slice(0,200),shortName:coordinateLabel(p.shortName)?"":String(p.shortName||"").slice(0,100),geoSource:p.geoSource==="OSM"?"OSM":p.geoSource==="MSN"?"MSN":"",mode:"收藏"};}
function savePrefs(prefs){const s=JSON.stringify(prefs);if(s.length>30000)throw Error("收藏设置过大");FM.writeString(PREFS_PATH,s);}
function updatePrefs(prefs,action,id,delta){
  const next={animation:prefs.animation,cities:prefs.cities.slice()};
  const i=next.cities.findIndex(x=>cityID(x)===id);
  if(action==="remove"&&i>=0)next.cities.splice(i,1);
  else if(action==="move"&&i>=0&&Number.isInteger(delta)&&Math.abs(delta)===1&&i+delta>=0&&i+delta<next.cities.length){const t=next.cities[i];next.cities[i]=next.cities[i+delta];next.cities[i+delta]=t;}
  else if(action==="animation")next.animation=id===true;
  savePrefs(next);return next;
}
function addFavorite(prefs,p){
  if(!validPlace(p))throw Error("无效地点");
  if(prefs.cities.some(x=>placeKey(x)===placeKey(p)))return prefs;
  if(prefs.cities.length>=MAX_CITIES)throw Error("最多收藏 "+MAX_CITIES+" 个城市");
  const next={animation:prefs.animation,cities:[...prefs.cities,cityRecord(p)]};savePrefs(next);return next;
}
function cityState(p,result,prefs){
  const active=cityID(p),cities=[{id:"gps",name:gpsSlot(p)?displayPlace(p,result?.data):"当前位置",label:gpsSlot(p)?locationStatus(p):"自动定位"}];
  for(const c of prefs.cities) cities.push({id:cityID(c),name:displayPlace(c),label:c.label});
  if(!cities.some(c=>c.id===active))cities.push({id:active,name:displayPlace(p,result?.data),label:"当前查看 · 未收藏",temporary:true});
  return {active,cities,animation:prefs.animation,canSave:!gpsSlot(p)&&!prefs.cities.some(c=>cityID(c)===active),name:displayPlace(p,result?.data)};
}
async function searchCities(q){
  q=cleanQuery(q);if(!q||q.length>100)throw Error("请输入有效地点");
  const m=q.match(/^(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)$/);
  if(m){const lat=Number(m[1]),lon=Number(m[2]);if(!coordsValid(lat,lon))throw Error("经纬度超出范围");return [{lat,lon,label:"指定坐标 "+q,mode:"固定"}];}
  const c=placeRead(q);
  if(c&&Array.isArray(c.candidates)&&c.candidates.length&&!c.osmFailed)return c.candidates.filter(validPlace);
  const msn=await getMSNPlace(q).catch(()=>null);
  let failed=false;
  const osm=msn&&/[省市].{1,}[区县镇乡街道]$/.test(q)?[]:await getOSMPlaces(q).catch(()=>{failed=true;return []});
  const candidates=mergePlaces(msn,osm,q);
  if(!candidates.length)throw Error(failed?"地点服务暂不可用，请重试":"未找到地点，请补充省市、区县");
  placeSave(q,{candidates,osmFailed:failed,...(validPlace(c?.selected)?{selected:c.selected}:{})});return candidates;
}
// 最近定位只保存在 Scriptable 本机；不覆盖为默认坐标，不记录定位失败坐标。
const LOC_PATH=FM.joinPath(FM.documentsDirectory(),"MSNWeatherV32-location.json");
const LOC_REUSE=15*60000;
function lastLocation(){
  const r=readJSON(LOC_PATH),now=Date.now();
  if(!r||!coordsValid(r.lat,r.lon)||!Number.isFinite(r.at)||r.at<=0||r.at>now+60000)return null;
  return {lat:r.lat,lon:r.lon,at:r.at,accuracy:Number.isFinite(r.accuracy)&&r.accuracy>=0?r.accuracy:null,label:typeof r.label==="string"?r.label.slice(0,120):"上次位置"};
}
function saveLocation(r){
  try{FM.writeString(LOC_PATH,JSON.stringify(r));return true;}catch(e){return false;}
}
function locationAge(at){const minutes=Math.max(0,Math.floor((Date.now()-at)/60000));return minutes<1?"刚刚":minutes<60?minutes+"分钟前":minutes<1440?Math.floor(minutes/60)+"小时前":Math.floor(minutes/1440)+"天前";}
function locationStatus(p){return p.locationState==="widget"?"桌面组件位置":p.locationState==="fresh"?"本次定位成功":p.locationState==="recent"?"上次定位 · "+locationAge(p.locationAt):p.locationState==="history"?"定位暂不可用 · "+locationAge(p.locationAt)+"的位置":p.locationState==="default"?"定位暂不可用 · 默认北京":p.mode||"";}
function gpsRecord(r,state){return {lat:r.lat,lon:r.lon,label:r.label||"当前位置",mode:"定位",locationState:state,locationAt:r.at,accuracy:r.accuracy};}
function updateLocationLabel(p,d){
  if(!gpsSlot(p)||!d||!validSnapshot(d,p)||!d.label)return;
  const old=lastLocation();
  if(old&&old.at===p.locationAt&&placeKey(old)===placeKey(p)&&old.label!==d.label){saveLocation({...old,label:String(d.label).slice(0,120)});}
}
let gpsInFlight=null;
async function locateGPS(manual=false){
  const start=Date.now(),old=lastLocation(),limit=manual?15000:config.runsInWidget?5000:10000;
  if(!manual&&old&&start-old.at<LOC_REUSE){recordDiag("gps",start,"使用近期定位","",{accuracy:old.accuracy,locationAt:old.at});return gpsRecord(old,"recent");}
  try{
    // 同一原生定位未结束时复用；超时不会把迟到坐标写入文件。
    if(!gpsInFlight){
      if(manual&&typeof Location.setAccuracyToHundredMeters==="function")Location.setAccuracyToHundredMeters();
      else Location.setAccuracyToKilometer();
      const op=Promise.resolve(Location.current());gpsInFlight=op;
      op.then(()=>{if(gpsInFlight===op)gpsInFlight=null;},()=>{if(gpsInFlight===op)gpsInFlight=null;});
    }
    const active=gpsInFlight;
    let l;try{l=await timeout(active,limit,"GPS 获取超时");}finally{if(gpsInFlight===active)gpsInFlight=null;}
    if(!coordsValid(l.latitude,l.longitude))throw Error("GPS 返回无效坐标");
    const r={lat:l.latitude,lon:l.longitude,at:Date.now(),accuracy:Number.isFinite(l.horizontalAccuracy)&&l.horizontalAccuracy>=0?l.horizontalAccuracy:null,label:"当前位置"};
    if(old&&distance(old,r)<0.2){r.label=old.label;if(!manual){r.lat=old.lat;r.lon=old.lon;}}
    const saved=saveLocation(r);recordDiag("gps",start,saved?"定位成功":"定位成功，记录保存失败","",{accuracy:r.accuracy,locationAt:r.at});return gpsRecord(r,"fresh");
  }catch(e){
    const fallback=lastLocation();recordDiag("gps",start,fallback?"定位失败 · 使用历史":"定位失败 · 默认",errorText(e),{accuracy:fallback?.accuracy??null,locationAt:fallback?.at??null});
    return fallback?gpsRecord(fallback,"history"):{lat:SETTINGS.defaultLat,lon:SETTINGS.defaultLon,label:SETTINGS.defaultName,mode:"定位",locationState:"default"};
  }
}
function diagnostics(p){
  const last=lastLocation();
  return {gps:DIAG.gps,weather:DIAG.weather,bridge:DIAG.bridge,location:locationStatus(p),lastAt:last?.at??null,accuracy:last?.accuracy??null,history:historyEntries().slice(0,10)};
}
// 背景仅为视觉表示，不代表实际云形、雨量或雷电强度。
const SKY_COLORS={clear:["#205a88","#426c82","#122f44"],cloud:["#40586b","#708391","#253849"],overcast:["#414b5c","#697987","#293847"],rain:["#263c54","#486578","#152c3f"],snow:["#485f75","#8396a5","#31485e"],thunder:["#302c49","#484761","#171e33"],fog:["#495864","#849098","#31434c"],unknown:["#263847","#3a5161","#182a38"]};
function weatherTheme(d,now=Date.now()){
  const c=d?.current||{},cap=String(c.cap||"");let kind="unknown";
  if(/雷|thunder/i.test(cap))kind="thunder";else if(/雪|冰雹|冰粒|snow|sleet|hail/i.test(cap))kind="snow";else if(/雨|rain|drizzle|shower/i.test(cap))kind="rain";else if(/雾|霾|fog|mist|haze/i.test(cap))kind="fog";else if(/阴|overcast/i.test(cap))kind="overcast";else if(/云|cloud/i.test(cap))kind="cloud";else if(/晴|clear|sunny/i.test(cap))kind="clear";
  const date=isoWithLocalOffset(now,d?.offset||0).slice(0,10),day=d?.days?.find(x=>x.date===date);
  const rise=Date.parse(day?.sunrise),set=Date.parse(day?.sunset);
  const night=Number.isFinite(rise)&&Number.isFinite(set)&&set>rise?(now<rise||now>=set):/^n/i.test(c.symbol||"");
  const dayColors=SKY_COLORS[kind],nightColors=kind==="clear"?["#111b39","#293958","#101b2c"]:kind==="unknown"?SKY_COLORS.unknown:["#18243a",SKY_COLORS[kind][0],"#101e30"];
  return {kind,night,colors:night?nightColors:dayColors,dayColors,nightColors,rise:Number.isFinite(rise)?rise:null,set:Number.isFinite(set)?set:null};
}

async function manualInput() {
  const a=new Alert();
  a.title="MSN 天气 V3.2.4";
  a.message="输入城市、区县、乡镇、街道、英文地名或纬度,经度。\n留空 = 自动定位；fixed = 北京。";
  a.addTextField("例如 北京市朝阳区","");
  a.addAction("搜索 / 预览");
  a.addCancelAction("取消");
  const i=await a.presentAlert();
  if(i<0)throw locationError("","已取消地点输入");return cleanQuery(a.textFieldValue(0));
}
async function chooseLocation() {
  const home={lat:SETTINGS.defaultLat,lon:SETTINGS.defaultLon,label:SETTINGS.defaultName,mode:"默认"};
  const qp=args.queryParameters||{};
  let param=options().place;
  const manual=!!config.runsInApp&&!config.runsInWidget;
  if(manual&&!param&&!qp.action)param="auto";
  const token=param.toLowerCase();
  if(manual&&qp.action==="detail"&&qp.widget==="1"&&token==="auto"){
    const lat=numeric(qp.lat),lon=numeric(qp.lon),last=lastLocation();
    if(coordsValid(lat,lon)){
      if(last&&placeKey(last)===placeKey({lat,lon}))return gpsRecord(last,"recent");
      return {lat,lon,label:"组件位置",mode:"定位",locationState:"widget"};
    }
  }
  if(manual&&(!qp.action||qp.action==="detail")&&(!param||["auto","自动","自动定位","gps"].includes(token))){
    const last=lastLocation();if(last)return gpsRecord(last,Date.now()-last.at<LOC_REUSE?"recent":"history");
  }
  if(token==="fixed"||token==="默认"||!SETTINGS.autoLocation&&!param)return {...home,mode:"固定"};
  if(param&&!["auto","自动","自动定位","gps"].includes(token)) {
    const m=param.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if(m) {
      if(!coordsValid(Number(m[1]),Number(m[2])))throw new Error("经纬度超出范围");
      return {lat:Number(m[1]),lon:Number(m[2]),label:"指定位置",mode:"固定",shortName:qp.action?String(qp.label||"").slice(0,100):"",geoSource:qp.action&&qp.geo==="osm"?"OSM":""};
    }
    return await resolvePlace(param,(manual&&!qp.action)||qp.choose==="1");
  }
  return await locateGPS();
}

function dateValue(x) {
  return typeof x === "string" ? x : x && x.dataValue || "";
}
function isoWithLocalOffset(date, offsetMinutes) {
  let d = new Date(date);
  if (!Number.isFinite(d.getTime())) return "";
  return new Date(d.getTime()+offsetMinutes*60000).toISOString().slice(0,16);
}
function findOffset(raw) {
  const s = String(raw.lastUpdated || "");
  const m = s.match(/([+-])(\d\d):(\d\d)$/);
  if (m) return (m[1] === "-" ? -1 : 1)*(Number(m[2])*60+Number(m[3]));
  if (s.endsWith("Z")) return 0;
  const o = raw.source && raw.source.utcOffset;
  if (typeof o === "string") {
    const z = o.match(/^([+-]?)(\d\d):(\d\d)/);
    if (z) return (z[1] === "-" ? -1 : 1)*(Number(z[2])*60+Number(z[3]));
  }
  throw new Error("MSN 未提供可识别的当地时区");
}


// V3：缓存与数据模型。仅保存必要 JSON；不保存 MSN 网页或地图瓦片。
function options(){
  const q=args.queryParameters||{}, raw=String(args.widgetParameter||q.place||"").trim();
  let place=raw,view=q.view||"overview";
  if(/^place=|^view=/i.test(raw)){
    place="";
    for(const pair of raw.split(";")){
      const j=pair.indexOf("=");if(j<0)continue;
      const k=pair.slice(0,j).trim().toLowerCase(),v=pair.slice(j+1).trim();
      if(k==="place")place=v;if(k==="view")view=v;
    }
  }
  return {place:cleanQuery(place),view:["overview","rain","days","detail"].includes(view)?view:"overview"};
}
function localLink(p,action="detail",view="overview"){
  // 用已解析的坐标打开详情，不重复触发地名选择或 GPS。
  return "scriptable:///run/"+encodeURIComponent(Script.name())+
    "?place="+encodeURIComponent(gpsSlot(p)?"auto":p.lat+","+p.lon)+"&action="+action+"&view="+view+"&widget=1"+(gpsSlot(p)?"&lat="+p.lat+"&lon="+p.lon:"")+(p.shortName&&!coordinateLabel(p.shortName)?"&label="+encodeURIComponent(p.shortName):"")+(p.geoSource==="OSM"?"&geo=osm":"");
}
function cacheEntries(){
  if(!FM.fileExists(DIR))return [];
  return FM.listContents(DIR).filter(n=>/^(archive|place|weather|day|retry|hist|attempt|tmp)-[a-z0-9_.-]+\.json$/i.test(n)).map(n=>{
    const path=FM.joinPath(DIR,n);try{return {path,kb:FM.fileSize(path),mtime:Number(FM.modificationDate(path))||0};}catch(e){return {path,kb:NaN,mtime:0};}
  }).filter(x=>Number.isFinite(x.kb)&&x.kb>=0).sort((a,b)=>a.mtime-b.mtime);
}
function prune(reserveKB=0,except=""){
  const list=cacheEntries();let total=list.reduce((a,x)=>a+x.kb,0);
  const limit=SETTINGS.cacheMB*1000;
  for(const x of list){
    if(total+reserveKB<=limit)break;
    if(x.path===except||x.path.includes("/tmp-")&&Date.now()-x.mtime<60000)continue;
    try{if(FM.fileExists(x.path))FM.remove(x.path);total-=x.kb;}catch(e){}
  }
  return total;
}
function writeBounded(path,obj){
  try{
    if(!FM.fileExists(DIR))FM.createDirectory(DIR,true);
    const s=JSON.stringify(obj),reserve=s.length*4/1000+4; // 保守 UTF-8 上界
    const old=FM.fileExists(path)?FM.fileSize(path)||0:0;
    if(reserve>SETTINGS.cacheMB*1000)return;
    if(prune(reserve,path)+reserve-old>SETTINGS.cacheMB*1000)return;
    FM.writeString(path,s);prune();
  }catch(e){console.log("缓存管理："+e);}
}
function readJSON(path){try{return JSON.parse(FM.readString(path));}catch(e){return null;}}
function placeKey(p){return p.lat.toFixed(4)+"_"+p.lon.toFixed(4);}
function cacheFile(p){return FM.joinPath(DIR,"weather-"+placeKey(p)+".json");}
function uniqueToken(){return Date.now()+"-"+Math.random().toString(36).slice(2,12);}
function versionPaths(base){
  if(!FM.fileExists(DIR))return [];
  const name=base.slice(DIR.length+1).replace(/\.json$/,"")+".v-";
  return FM.listContents(DIR).filter(n=>n.startsWith(name)&&n.endsWith(".json")).map(n=>FM.joinPath(DIR,n));
}
function compareVersion(a,b){return (a.observed-b.observed)||(a.fetchedAt-b.fetchedAt);}
function newestVersion(base,valid){
  let best=null;
  for(const path of [base,...versionPaths(base)]){const d=readJSON(path);if(valid(d)&&(!best||compareVersion(d,best)>0))best=d;}
  return best;
}
function publishVersion(base,d,valid){
  const prior=newestVersion(base,valid);
  if(prior&&compareVersion(prior,d)>0)return {data:prior,stored:true,older:true};
  const final=base.replace(/\.json$/,"")+".v-"+uniqueToken()+".json",temp=FM.joinPath(DIR,"tmp-"+uniqueToken()+".json");
  let stored=false;
  try{
    if(!FM.fileExists(DIR))FM.createDirectory(DIR,true);
    const payload=JSON.stringify(d),reserve=payload.length*4/1000+4;
    if(reserve>SETTINGS.cacheMB*1000||prune(reserve,base)+reserve>SETTINGS.cacheMB*1000)throw Error("缓存空间不足");
    FM.writeString(temp,payload);
    // 临时文件不参与读取；同目录移入唯一正式文件名，不覆盖另一进程版本。
    FM.move(temp,final);stored=true;
    const check=readJSON(final);if(!valid(check))throw Error("缓存校验失败");
    const latest=newestVersion(base,valid)||d;
    // 只删除严格较旧版本，绝不删除同时出现的更新版本；保留同时间并发版本供下次清理。
    for(const path of versionPaths(base)){if(path===final)continue;const x=readJSON(path);if(x&&compareVersion(x,latest)<0&&FM.fileExists(path))try{FM.remove(path);}catch(e){}}
    prune();
    return {data:latest,stored,older:compareVersion(latest,d)>0};
  }catch(e){try{if(FM.fileExists(temp))FM.remove(temp);}catch(ignore){}return {data:newestVersion(base,valid)||d,stored:false,older:false};}
}
function archiveFile(p){return FM.joinPath(DIR,"archive-"+placeKey(p)+".json");}
function readings(p,d){
 const map=new Map(),now=Date.now(),stored=readJSON(archiveFile(p));
 const add=h=>{if(!h||!Number.isFinite(h.ts)||h.ts>now||now-h.ts>86400000)return;
 const k=Math.floor(h.ts/3600000),old=map.get(k);
 if(!old||(!h.sample&&old.sample)||!!h.sample===!!old.sample&&h.ts>=old.ts)map.set(k,{...h,zone:h.zone??d.offset,rain:h.rain??old?.rain??null});};
 if(Array.isArray(stored))stored.forEach(add);
 (d?.past||[]).forEach(add);
 if(d?.current&&Number.isFinite(d.observed))add({ts:d.observed,temp:d.current.temp,cap:d.current.cap,sample:true,rain:null});
 return [...map.values()].sort((a,b)=>b.ts-a.ts);
}
function pastPanel(p,d){
 const a=readings(p,d),e=escapeHTML;
 const rows=a.map(h=>{const t=isoWithLocalOffset(h.ts,h.zone??d.offset);return '<div class="reading"><span>'+e(t.slice(5,10)+' '+t.slice(11,16))+'</span><span>'+e(h.cap||"—")+'</span><b>'+e(degrees(h.temp))+'</b><b>'+e(displayNumber(h.rain," mm"))+'</b></div>';}).join("");
 return '<details class="past"><summary>过去 24 小时 <span>气温与雨量 ›</span></summary><div class="reading legend"><span>当地时间</span><span>天气</span><span>气温</span><span>雨量</span></div>'+ (rows||'<p>暂无历史记录</p>')+'<p class="hint">每小时最多一条，优先使用 MSN 历史记录，其余取刷新时的实况。仅列已记录时段。'+(a.some(h=>h.rain!=null)?"":"MSN 未提供这些时段的雨量。")+'— 表示缺失，不能当作零降水。</p></details>';
}
function sharedWeather(p){return newestVersion(cacheFile(p),d=>validSnapshot(d,p));}
function historyEntries(){
  if(!FM.fileExists(DIR))return [];
  return FM.listContents(DIR).filter(n=>n.startsWith("hist-")&&n.endsWith(".json")).sort().reverse().slice(0,80).map(n=>readJSON(FM.joinPath(DIR,n))).filter(Boolean);
}
function recordHistory(reason,start,status,d){
  try{
    writeBounded(FM.joinPath(DIR,"hist-"+uniqueToken()+".json"),{at:Date.now(),reason,status,ms:Math.max(0,Date.now()-start),observed:d?.observed??null,fetchedAt:d?.fetchedAt??null});
    const names=FM.listContents(DIR).filter(n=>n.startsWith("hist-")&&n.endsWith(".json")).sort().reverse();
    for(const n of names.slice(80))try{FM.remove(FM.joinPath(DIR,n));}catch(e){}
  }catch(e){}
}
function diagnosticReport(p){
  const d=sharedWeather(p);
  return JSON.stringify({version:"3.2.4",at:new Date().toISOString(),source:"MSN",runtime:config.runsInWidget?"widget":"app",refreshMinutes:SETTINGS.refreshMinutes,cache:cacheInfo(),locationState:p.locationState||p.mode,lastLocationAt:lastLocation()?.at??null,weather:d?{observed:d.observed,fetchedAt:d.fetchedAt}:null,bridge:{errors:DIAG.bridge.errors,last:DIAG.bridge.last},history:historyEntries(),note:"不含坐标、地名、网络URL或原始错误文本；仅本机生成，分享由用户选择。"},null,2);
}
async function exportDiagnostic(p){
  const report=diagnosticReport(p),path=FM.joinPath(FM.documentsDirectory(),"MSNWeather-diagnostic-latest.json");
  FM.writeString(path,report);
  await timeout(ShareSheet.present([path]),25000,"分享页面仍在打开");
}
function safeMSN(url){
  // 仅允许公开 MSN weather 链接；移除追踪 ID，不使用私有密钥。
  const s=String(url||"").replace(/&amp;/g,"&");
  if(!/^https:\/\/(?:www\.)?msn\.(?:com|cn)\/(?:[a-z]{2}-[a-z]{2}\/)?weather(?:[/?#]|$)/i.test(s))return "";
  return s.replace(/([?&])(?:cvid|ocid|alertid)=[^&#]*/gi,"$1").replace(/\?&+/,"?").replace(/&&+/g,"&").replace(/[?&]$/,"");
}
function mapURL(p,d){return safeMSN(d?.map)||"https://www.msn.com/zh-cn/weather/maps/precipitation/in-"+p.lat.toFixed(4)+","+p.lon.toFixed(4)+"?lat="+p.lat.toFixed(4)+"&lon="+p.lon.toFixed(4)+"&weadegreetype=C&zoom=8";}
function rawState(html){
  const m=html.match(/<script\b(?=[^>]*\bid=["']redux-data["'])[^>]*>([\s\S]*?)<\/script\s*>/i);
  if(!m)throw new Error("MSN 未返回预报 JSON");
  const raw=JSON.parse(m[1]).WeatherData?.["_@STATE@_"];
  if(!raw?.currentCondition||!Array.isArray(raw.forecast))throw new Error("MSN 数据结构变化");
  return raw;
}
function valueMM(v){if(typeof v==="string")v=v.replace(/\s*(毫米|mm)$/i,"");const x=numeric(v);return x!==null&&x>=0?x:null;}
function str(v){return typeof v==="string"?v.slice(0,1200):"";}
function dateOf(day,offset){return str(day.almanac?.valid).slice(0,10)||isoWithLocalOffset(dateValue(day.day||day.validTime),offset).slice(0,10);}
function parseMSN(html,p,fetchedAt=Date.now(),dayOnly=false){
  const r=rawState(html),c=r.currentCondition.currentRaw||{},u=r.currentCondition.unitsRaw||{},l=r.currentLocation||{};
  if(!/°C|Celsius|摄氏/i.test(String(u.temperature||r.currentCondition.degreeSetting||"")))throw new Error("MSN 非摄氏单位");
  const coord={lat:numeric(l.latitude),lon:numeric(l.longitude)};
  if(!coordsValid(coord.lat,coord.lon)||distance(p,coord)>5||r.fallbackedLocation)throw new Error("MSN 返回地点不匹配");
  const offset=findOffset(r),observed=Date.parse(c.created||r.lastUpdated);
  if(!Number.isFinite(observed)||Math.abs(fetchedAt-observed)>12*3600000||observed>fetchedAt+300000)throw new Error("MSN 观测时间异常");
  const metric=u.height==="毫米"||u.height==="mm";
  const days=[],hours=[],seen=new Set();
  for(const x of r.forecast){
    const date=dateOf(x,offset);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
    const summaries=x.dayNightSummaries?.dataValue||[];
    days.push({date,high:numeric(x.highTemp),low:numeric(x.lowTemp),cap:str(x.cap||x.dayCap),symbol:str(x.symbol||x.daySymbol),pop:probability(x.precipitation),
      rain:metric?valueMM(x.rainAmount):null,snow:metric?valueMM(x.snowAmount):null,uv:numeric(x.uv),uvDesc:str(x.uvDesc),
      sunrise:str(x.almanac?.sunrise),sunset:str(x.almanac?.sunset),moon:str(x.almanac?.moonPhase),
      dayText:(summaries.find(a=>a[0]==="day")?.[1]||[]).join(" "),nightText:(summaries.find(a=>a[0]==="night")?.[1]||[]).join(" "),link:safeMSN(x.deepLink)});
    for(const h of x.hourly||[]){
      const ts=Date.parse(dateValue(h.time)||h.timeStr);
      if(!Number.isFinite(ts)||seen.has(ts))continue;seen.add(ts);
      const local=str(h.timeStr).slice(0,16)||isoWithLocalOffset(ts,offset);
      hours.push({ts,date:local.slice(0,10),local:local.slice(11,16),cap:str(h.cap),symbol:str(h.symbol),
        temp:numeric(h.temperature),feels:numeric(h.feels),pop:probability(h.precipitation),rain:metric?valueMM(h.rainAmount):null,snow:metric?valueMM(h.snowAmount):null,
        humidity:probability(h.humidity),wind:numeric(h.windSpeed),uv:numeric(h.uv),pressure:numeric(h.airPressure),cloud:probability(h.cloudCover),dew:numeric(h.dewPt)});
    }
  }
  hours.sort((a,b)=>a.ts-b.ts);days.sort((a,b)=>a.date.localeCompare(b.date));
  if(numeric(c.temp)===null||!days.length||(!hours.length&&!dayOnly))throw new Error("MSN 必要字段缺失");
  const today=isoWithLocalOffset(fetchedAt,offset).slice(0,10);
  if(!dayOnly&&!days.some(x=>x.date===today))throw new Error("MSN 今日预报缺失");
  const n=r.nowcasting||{},t=Date.parse(n.timestamp),step=numeric(n.minutesBetweenHorrizons);
  // precipRate 数值真实；单位尚未与 MSN 文档独立核实，仅标相对强度。
  const rates=Array.isArray(n.precipitationRate)?n.precipitationRate.slice(0,180).map(valueMM):[];
  const nowcast=Number.isFinite(t)&&step>0&&step<=60&&rates.length>1?{ts:t,step,rates,summary:str(n.summary||n.shortSummary),minutes:numeric(n.minutesToTransit)}:null;
  const alerts=(Array.isArray(r.alertsInfoList)?r.alertsInfoList:(r.alertsInfo?[r.alertsInfo]:[])).flatMap(a=>{
    const start=Date.parse(a.start),end=Date.parse(a.end);
    return str(a.title)&&Number.isFinite(start)&&Number.isFinite(end)&&end>start?[{title:str(a.title),severity:str(a.severity),credit:str(a.credit),start,end,guide:str(a.safetyGuide)}]:[];
  });
  const lifeNames={"1:1":"穿衣指数","1:2":"紫外线指数","1:3":"风寒","2:10":"雨伞指数","3:24":"户外运动 / 跑步","3:26":"其他活动"};
  const life=(r.lifeActivityData?.days?.[0]?.lifeDailyIndices||[]).map(x=>({name:lifeNames[x.type+":"+x.subType]||"生活活动 "+x.type+":"+x.subType,status:str(x.taskbarSummary||x.shortSummary),summary:str(x.summary)}));
  let map="";
  for(const m of html.matchAll(/href=["']([^"']*\/weather\/maps\/precipitation[^"']*)["']/gi)){map=safeMSN(m[1]);if(map)break;}
  const past=[];
  for(const h of Array.isArray(r.pastData?.todayPastHours)?r.pastData.todayPastHours:[]){
    const ts=Date.parse(h.timeStr||dateValue(h.time));
    if(Number.isFinite(ts)&&ts<observed&&observed-ts<=86400000)past.push({ts,temp:numeric(h.temperature),cap:str(h.cap),rain:/^(毫米|mm)$/.test(h.precipitationHeightUnit||u.height)?valueMM(h.rainAmount):null});
  }
  return {past,version:3,lat:p.lat,lon:p.lon,fetchedAt,observed,offset,label:[l.subRegion||l.region,l.locality].filter(Boolean).join("·")||str(l.displayName)||"指定地点",
    provider:str(r.provider?.name),current:{temp:numeric(c.temp),feels:numeric(c.feels),cap:str(c.cap),symbol:str(c.symbol),humidity:probability(c.rh),
    wind:str(c.pvdrWindDir)+" "+(numeric(c.windSpd)??"—")+" "+str(u.speed),gust:numeric(c.windGust),dew:numeric(c.dewPt),pressure:numeric(c.baro),vis:numeric(c.vis),cloud:probability(c.cloudCover),
    uv:numeric(c.uv),aqi:numeric(c.aqi),aqiSeverity:str(c.aqiSeverity),pollutant:str(c.primaryPollutant),aqiTime:str(c.aqiValidTime)},days,hours,nowcast,alerts,life,map};
}
function validSnapshot(d,p,now=Date.now()){
  return d?.version===3&&coordsValid(d.lat,d.lon)&&distance(p,d)<0.03&&d.current&&Array.isArray(d.days)&&Array.isArray(d.hours)&&Number.isFinite(d.fetchedAt)&&d.fetchedAt<=now+60000&&now-d.fetchedAt<SETTINGS.cacheHours*3600000&&Number.isFinite(d.observed)&&d.observed<=now+60000&&now-d.observed<SETTINGS.cacheHours*3600000;
}
function freshNowcast(d,now=Date.now()){
  const n=d.nowcast;if(!n||now<n.ts-60000||now-n.ts>SETTINGS.nowcastMinutes*60000)return null;
  const start=Math.max(0,Math.ceil((now-n.ts)/(n.step*60000)));
  const rates=n.rates.slice(start);
  if(rates.length<2)return null;
  // 原文倒计时不自行递减，超过一个采样间隔只保留图和源时间。
  return {...n,rates,ts:n.ts+start*n.step*60000,sourceTs:n.ts,summary:now-n.ts<n.step*60000?n.summary:"短时预报 · 源时刻 "+isoWithLocalOffset(n.ts,d.offset).slice(11,16)};
}
function activeAlerts(d,now=Date.now()){
  return now-d.fetchedAt<=60*60000?(d.alerts||[]).filter(a=>a.start<=now&&now<a.end):[];
}
async function fetchHTML(url){
  if(!safeMSN(url))throw new Error("非 MSN 天气地址");
  const q=new Request(url);q.headers={"User-Agent":UA,"Accept-Language":"zh-CN,zh;q=0.9","Accept":"text/html,application/xhtml+xml"};q.timeoutInterval=10;
  const h=await timeout(q.loadString(),12000,"MSN 请求超时");if(q.response?.statusCode!==200)throw new Error("MSN HTTP "+q.response?.statusCode);return h;
}
async function weatherCore(p,force=false,entry=false){
  const path=cacheFile(p),old=sharedWeather(p),valid=!!old,now=Date.now();
  const retry=FM.joinPath(DIR,"retry-"+placeKey(p)+".json"),r=readJSON(retry);
  const attempt=FM.joinPath(DIR,"attempt-"+placeKey(p)+".json"),last=readJSON(attempt);
  if(entry&&!force&&((valid&&now-old.fetchedAt<60000)||(Number.isFinite(last?.at)&&now-last.at<60000&&now>=last.at))){
    if(valid)return {data:old,cached:true,skipped:true};throw Error("一分钟内已尝试刷新，请手动重试");
  }
  if(valid&&!force&&!entry&&now-old.fetchedAt<SETTINGS.refreshMinutes*60000)return {data:old,cached:true,skipped:true};
  if(!force&&!entry&&r?.until>now){if(valid)return {data:old,cached:true,skipped:true};throw Error("MSN 暂时不可用，稍后重试");}
  writeBounded(attempt,{at:now});
  try{
    let d;
    try{d=parseMSN(await fetchHTML(pageURL(p)),p,now);}
    catch(primary){
      const today=valid?isoWithLocalOffset(Date.now(),old.offset).slice(0,10):"";
      const fallback=valid&&(force||entry)?safeMSN(old.days.find(x=>x.date===today)?.link):"";
      if(!fallback)throw primary;
      d=parseMSN(await fetchHTML(fallback),p,now);
    }
    const committed=publishVersion(path,d,x=>validSnapshot(x,p));
    try{writeBounded(archiveFile(p),readings(p,committed.data));}catch(ignore){}
    if(FM.fileExists(retry))try{FM.remove(retry);}catch(e){}
    return {data:committed.data,cached:committed.older,stored:committed.stored,older:committed.older};
  }catch(e){
    const count=Math.min(5,(r?.count||0)+1);writeBounded(retry,{count,until:Date.now()+Math.min(120,5*2**count)*60000});
    const latest=sharedWeather(p);if(latest)return {data:latest,cached:true,error:errorText(e)};throw e;
  }
}
const weatherInFlight=new Map();
async function weather(p,force=false,reason="routine"){
  const start=Date.now(),key=placeKey(p),entry=reason==="entry";
  try{
    let op=weatherInFlight.get(key);
    if(!op){op=weatherCore(p,force,entry);weatherInFlight.set(key,op);op.then(()=>{if(weatherInFlight.get(key)===op)weatherInFlight.delete(key);},()=>{if(weatherInFlight.get(key)===op)weatherInFlight.delete(key);});}
    const r=await op;updateLocationLabel(p,r.data);
    const status=r.older?"拒绝较旧响应":r.skipped?"复用缓存":r.cached?"缓存回退":r.stored===false?"获取成功，缓存写入失败":"成功";
    recordDiag("weather",start,status,r.error||"");recordHistory(reason,start,status,r.data);return r;
  }catch(e){recordDiag("weather",start,"失败",errorText(e));recordHistory(reason,start,"失败",null);throw e;}
}
async function dayHours(p,day){
  const path=FM.joinPath(DIR,"day-"+placeKey(p)+"-"+day.date+".json"),old=newestVersion(path,x=>x?.date===day.date&&Array.isArray(x.hours)&&Number.isFinite(x.observed)&&Number.isFinite(x.fetchedAt));
  if(old?.date===day.date&&Date.now()-old.fetchedAt<3600000&&old.fetchedAt<=Date.now()+60000&&Array.isArray(old.hours))return old;
  if(!day.link)throw new Error("MSN 未返回该日链接");
  try{
    const started=Date.now(),d=parseMSN(await fetchHTML(day.link),p,started,true),hours=d.hours.filter(h=>h.date===day.date);
    if(!hours.length)throw new Error("MSN 未返回该日小时数据");
    const result={date:day.date,hours,fetchedAt:d.fetchedAt,observed:d.observed};return publishVersion(path,result,x=>x?.date===day.date&&Array.isArray(x.hours)&&Number.isFinite(x.observed)&&Number.isFinite(x.fetchedAt)).data;
  }catch(e){if(old?.date===day.date&&Date.now()-old.fetchedAt<12*3600000&&Array.isArray(old.hours))return {...old,stale:true};throw e;}
}
function fg(x) { return new Color(x); }
function text(parent,value,size,color=COLOR.primary,bold=false) {
  const t=parent.addText(String(value));
  t.font=bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor=fg(color); t.lineLimit=1; t.minimumScaleFactor=0.72;
  return t;
}
function iconName(cap,symbol) {
  cap=String(cap||""); const night=String(symbol||"").startsWith("n");
  if (/雷|thunder/i.test(cap)) return "cloud.bolt.rain.fill";
  if (/雪|冰雹|冰粒|snow|sleet|hail/i.test(cap)) return "cloud.snow.fill";
  if (/雨|rain|drizzle|shower/i.test(cap)) return "cloud.rain.fill";
  if (/雾|霾|fog|mist|haze/i.test(cap)) return "cloud.fog.fill";
  if (/阴|overcast/i.test(cap)) return "cloud.fill";
  if (/云|cloud/i.test(cap)) return night?"cloud.moon.fill":"cloud.sun.fill";
  if (/晴|clear|sunny/i.test(cap)) return night?"moon.stars.fill":"sun.max.fill";
  if (/风|wind/i.test(cap)) return "wind";
  return "cloud.fill";
}
function icon(parent,cap,symbol,size) {
  const n=iconName(cap,symbol);
  const sf=SFSymbol.named(n);
  sf.applyFont(Font.systemFont(size));
  const image=parent.addImage(sf.image);
  image.imageSize=new Size(size,size);
  image.tintColor=fg(/sun|moon/.test(n)?COLOR.accent:/rain|snow|bolt/.test(n)?COLOR.rain:COLOR.primary);
}
function stack(parent, horizontal=true) {
  const s=parent.addStack();
  horizontal?s.layoutHorizontally():s.layoutVertically();
  if(horizontal) s.centerAlignContent();
  return s;
}
function baseWidget(p,d) {
  const w=new ListWidget(); w.setPadding(14,16,14,16);
  const g=new LinearGradient(); g.colors=weatherTheme(d).colors.map(fg);g.locations=[0,0.48,1];
  g.startPoint=new Point(0,0);g.endPoint=new Point(1,1); w.backgroundGradient=g;
  w.url=pageURL(p);
  w.refreshAfterDate=new Date(Date.now()+SETTINGS.refreshMinutes*60000);
  return w;
}
function futureHours(d) {
  return d.hours.filter(h=>h.ts>Date.now()).slice(0,6);
}
function dayLabel(date,today) {
  if(date===today) return "今天";
  const d = new Date(date+"T00:00:00Z");
  const tomorrow = new Date(Date.parse(today+"T00:00:00Z")+86400000).toISOString().slice(0,10);
  return date===tomorrow?"明天":"周"+"日一二三四五六"[d.getUTCDay()];
}
function hourRow(w,hours,count) {
  const row=stack(w); row.spacing=4;
  const hs=hours.slice(0,count);
  if (!hs.length) { text(row,"逐小时预报暂无",10,COLOR.muted);return; }
  for(let i=0;i<hs.length;i++) {
    const h=hs[i], cell=stack(row,false);cell.centerAlignContent();
    const a=text(cell,h.local,10,COLOR.muted); a.centerAlignText();
    cell.addSpacer(1);icon(cell,h.cap,h.symbol,13);
    cell.addSpacer(1);
    text(cell,degrees(h.temp),11,COLOR.primary,true).centerAlignText();
    text(cell,percent(h.pop),10,COLOR.rain).centerAlignText();
    if(i<hs.length-1) row.addSpacer();
  }
}
function compactDays(w,ds,today) {
  const row=stack(w);
  for(let i=0;i<ds.length;i++) {
    const d=ds[i], cell=stack(row,false);
    text(cell,dayLabel(d.date,today),10,COLOR.muted);
    const v=stack(cell); icon(v,d.cap,d.symbol,13);v.addSpacer(3);
    text(v,degrees(d.low)+"/"+degrees(d.high),11,COLOR.primary,true);
    if(i<ds.length-1) row.addSpacer();
  }
}
function largeDays(w,ds,today) {
  for(const d of ds) {
    const r=stack(w);r.spacing=5;
    const label=stack(r);label.size=new Size(47,0);
    text(label,dayLabel(d.date,today),12,COLOR.primary,true);
    icon(r,d.cap,d.symbol,15);
    const condition=stack(r);condition.size=new Size(64,0);text(condition,d.cap||"—",11,COLOR.muted);
    r.addSpacer();
    text(r,percent(d.pop),11,COLOR.rain);
    r.addSpacer(9);
    text(r,degrees(d.low)+" / "+degrees(d.high),12,COLOR.primary,true);
    w.addSpacer(3);
  }
}
function displayNumber(x,unit=""){return x==null||!Number.isFinite(x)?"—":String(x)+unit;}
function graph(parent,n,width,height){
  if(!n){text(parent,"分钟降水暂无新数据",10,COLOR.muted);return;}
  const ctx=new DrawContext();ctx.size=new Size(width,height);ctx.opaque=false;ctx.respectScreenScale=true;
  const max=Math.max(0,...n.rates.filter(v=>v!==null)),bar=width/n.rates.length;
  ctx.setFillColor(fg(COLOR.rain));
  n.rates.forEach((v,i)=>{if(v!==null&&v>0) {const h=Math.max(1,(height-2)*v/(max||1));ctx.fillRect(new Rect(i*bar,height-h,Math.max(0.5,bar-1),h));}});
  const img=parent.addImage(ctx.getImage());img.imageSize=new Size(width,height);
  const line=stack(parent);text(line,isoWithLocalOffset(n.ts,n.offset||0).slice(11,16),9,COLOR.muted);
  line.addSpacer();text(line,isoWithLocalOffset(n.ts+(n.rates.length-1)*n.step*60000,n.offset||0).slice(11,16),9,COLOR.muted);
}
function render(p,{data:d,cached},family,view="overview"){
  const w=baseWidget(p,d),today=isoWithLocalOffset(Date.now(),d.offset).slice(0,10),ds=d.days.filter(x=>x.date>=today),day=ds[0],cur=d.current;
  const n=freshNowcast(d),alerts=activeAlerts(d);
  const header=stack(w);text(header,displayPlace(p,d),14,COLOR.primary,true);header.addSpacer();
  const stale=Date.now()-d.observed>120*60000||Date.now()-d.fetchedAt>120*60000;
  if(alerts.length)text(header,"⚠",15,COLOR.accent,true);
  if(stale)text(header,"旧",10,COLOR.accent,true);
  w.url=localLink(p,"detail",view);header.url=w.url;
  if(p.locationState==="default")text(w,"默认位置",9,COLOR.accent);
  else if(p.locationState==="history"&&Date.now()-p.locationAt>24*3600000)text(w,"历史位置",9,COLOR.accent);
  if(stale)text(w,"天气过期 · "+isoWithLocalOffset(d.observed,d.offset).slice(11,16),9,COLOR.accent);
  if(p.geoSource==="OSM")text(w,"地名 © OSM",8,COLOR.muted);
  if(family==="small"){
    w.addSpacer();
    const t=stack(w);text(t,degrees(cur.temp),46,COLOR.primary,false);t.addSpacer();icon(t,cur.cap,cur.symbol,27);
    w.addSpacer();
    text(w,cur.cap||"—",13,COLOR.primary,true);
    text(w,"高 "+degrees(day?.high)+"  低 "+degrees(day?.low),11,COLOR.primary);
    if(view==="detail")text(w,"体感 "+degrees(cur.feels)+" · AQI "+displayNumber(cur.aqi),10,COLOR.muted);
    else if(view==="rain")text(w,rainState(d).title,10,COLOR.rain);
    else if(view==="days")text(w,"明天 "+degrees(ds[1]?.high)+" / "+degrees(ds[1]?.low),10,COLOR.muted);
    else if(rainState(d).kind==="rain"||rainState(d).kind==="partial")text(w,rainState(d).title,10,COLOR.rain);
    return w;
  }
  if(family==="medium"&&view==="overview"){
    w.addSpacer();
    const body=stack(w),left=stack(body,false);left.size=new Size(108,0);
    const line=stack(left);text(line,degrees(cur.temp),39,COLOR.primary,false);line.addSpacer(3);icon(line,cur.cap,cur.symbol,22);
    text(left,cur.cap||"—",13,COLOR.primary);
    text(left,"低 "+degrees(day?.low)+"  高 "+degrees(day?.high),10,COLOR.muted);
    body.addSpacer(8);const hourly=stack(body,false);hourly.url=localLink(p,"detail","days");hourRow(hourly,futureHours(d),4);
    w.addSpacer();
    const rain=stack(w);rain.url=localLink(p,"detail","rain");text(rain,rainState(d).kind==="dry"?"近期无降水":rainState(d).title,10,COLOR.rain);rain.addSpacer();const map=stack(rain);map.url=mapURL(p,d);text(map,"地图 ›",10,COLOR.rain,true);
    return w;
  }
  w.addSpacer();
  const top=stack(w);text(top,degrees(cur.temp)+(family==="small"?"":"C"),38,COLOR.primary,false);
  top.addSpacer(4);icon(top,cur.cap,cur.symbol,24);top.addSpacer(5);
  const desc=stack(top,false);text(desc,cur.cap,12,COLOR.primary,true);text(desc,"体感 "+degrees(cur.feels),10,COLOR.muted);
  if(family!=="small"){top.addSpacer();text(top,degrees(day?.low)+" / "+degrees(day?.high),12,COLOR.accent);}
  if(family==="small"){w.addSpacer(4);text(w,"低 "+degrees(day?.low)+"  高 "+degrees(day?.high),11,COLOR.primary);w.addSpacer();text(w,n?rainState(d).title:futureHours(d)[0]?"下小时降水 "+percent(futureHours(d)[0].pop):"小时预报暂无",10,COLOR.rain);return w;}
  w.addSpacer();
  if(view==="days"&&family!=="small"){
    text(w,"10日预报 · 降水概率",11,COLOR.rain,true);w.addSpacer(4);if(family==="large")largeDays(w,ds.slice(0,10),today);else compactDays(w,ds.slice(0,4),today);w.addSpacer();w.url=localLink(p,"detail","days");return w;
  }
  if(view==="detail"){
    const items=[["AQI",displayNumber(cur.aqi)],["湿度",percent(cur.humidity)],["风",cur.wind],["露点",degrees(cur.dew)],["气压",displayNumber(cur.pressure," hPa")],["能见度",displayNumber(cur.vis," km")],["UV",displayNumber(day?.uv)],["月相",day?.moon||"—"]];
    for(let i=0;i<Math.min(items.length,family==="large"?8:4);i+=2){const row=stack(w);text(row,items[i].join("  "),11,COLOR.muted);row.addSpacer();text(row,items[i+1].join("  "),11,COLOR.muted);w.addSpacer(5);}
    if(family==="large"){text(w,"日出 "+(day?.sunrise.slice(11,16)||"—")+"  日落 "+(day?.sunset.slice(11,16)||"—"),12,COLOR.accent);w.addSpacer(8);for(const a of d.life.slice(0,5)){text(w,a.name+"  "+a.status,11,COLOR.muted);w.addSpacer(5);}}
  }else if(view==="rain"||family==="large"){
    const rain=stack(w,false);rain.url=localLink(p,"detail","rain");
    text(rain,rainState(d).title,11,COLOR.rain,true);
    if(rainState(d).kind==="rain"||rainState(d).kind==="partial")graph(rain,n?{...n,offset:d.offset}:null,260,family==="large"?28:18);
    const map=stack(w);map.url=mapURL(p,d);text(map,"打开 MSN 降水地图 ›",10,COLOR.rain,true);w.addSpacer(3);
    if(family==="large"){hourRow(w,futureHours(d),6);w.addSpacer(5);if(view==="rain"){text(w,"今日预报降雨量 "+displayNumber(day?.rain," mm"),11,COLOR.muted);w.addSpacer(4);text(w,"短时图：相对强度，非概率",10,COLOR.muted);}else largeDays(w,ds.slice(0,5),today);}
  }else{
    const rain=stack(w);rain.url=localLink(p,"detail","rain");text(rain,rainState(d).title,10,COLOR.rain);rain.addSpacer();const map=stack(rain);map.url=mapURL(p,d);text(map,"地图 ›",10,COLOR.rain,true);
    const hr=stack(w,false);hr.url=localLink(p,"detail","days");hourRow(hr,futureHours(d),6);w.addSpacer(3);
    compactDays(w,ds.slice(0,4),today);
  }
  w.addSpacer();return w;
}
function errorWidget(p,e){
  const w=baseWidget(p);text(w,"MSN 天气",16,COLOR.primary,true);w.addSpacer(8);
  const t=w.addText(e.placeQuery?"请选择地点":"天气暂不可用");t.font=Font.systemFont(12);t.textColor=fg(COLOR.accent);t.lineLimit=3;
  w.addSpacer();text(w,e.placeQuery?"点按重选地点":"点按刷新",11,COLOR.rain);
  w.url=e.placeQuery?scriptURL(e.placeQuery):localLink(p,"detail");return w;
}
function escapeHTML(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function safeJSON(v){return JSON.stringify(v).replace(/</g,"\\u003c").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");}
function rainState(d,now=Date.now()){
  const n=freshNowcast(d,now);
  if(!n){
    const raw=d.nowcast,expired=raw&&Number.isFinite(raw.ts)&&now>=raw.ts&&now-raw.ts>SETTINGS.nowcastMinutes*60000;
    return {kind:expired?"expired":"missing",title:expired?"短时预报已过期":"短时降水暂不可用",note:raw&&Number.isFinite(raw.ts)?"源时间 "+isoWithLocalOffset(raw.ts,d.offset).slice(11,16):"MSN 未返回有效分钟数据"};
  }
  const finite=n.rates.filter(v=>typeof v==="number"&&Number.isFinite(v)),end=n.ts+(n.rates.length-1)*n.step*60000;
  const range=isoWithLocalOffset(n.ts,d.offset).slice(11,16)+"–"+isoWithLocalOffset(end,d.offset).slice(11,16);
  const note=range+" · 源 "+isoWithLocalOffset(n.sourceTs,d.offset).slice(11,16);
  if(!finite.length)return {kind:"missing",title:"短时降水数据缺失",note};
  if(finite.every(v=>v===0)&&finite.length===n.rates.length)return {kind:"dry",title:"预测时段暂无降水",note};
  const kind=finite.length<n.rates.length?"partial":"rain";
  return {kind,title:kind==="partial"?"短时降水 · 部分数据缺失":n.summary||"短时降水预报",note,n};
}
function cacheInfo(){
  const list=cacheEntries();return {count:list.length,mb:list.reduce((s,x)=>s+x.kb,0)/1000,limit:SETTINGS.cacheMB};
}
function alertTone(a){const s=String(a.title||"")+" "+String(a.severity||"");return /红|red/i.test(s)?"red":/橙|orange/i.test(s)?"orange":/黄|yellow/i.test(s)?"yellow":/蓝|blue/i.test(s)?"blue":"neutral";}
function skyGlyph(cap,symbol){
  const night=String(symbol||"").startsWith("n");
  if(/雷|thunder/i.test(cap))return "⛈";
  if(/雪|冰雹|冰粒|snow|sleet/i.test(cap))return "❄";
  if(/雨|rain|drizzle|shower/i.test(cap))return "🌧";
  if(/雾|霾|fog|mist|haze/i.test(cap))return "≋";
  if(/阴|overcast/i.test(cap))return "☁";
  if(/多云|cloud/i.test(cap))return night?"☁":"🌤";
  if(/晴|clear|sunny/i.test(cap))return night?"☾":"☀";
  return "—";
}
function snapshotUI(p,result,initial="overview",prefs=loadPrefs()){
  const missing=!result.data,d=result.data||{offset:0,label:p.label,current:{},days:[],hours:[],life:[],alerts:[],nowcast:null},now=Date.now(),today=isoWithLocalOffset(now,d.offset).slice(0,10),day=d.days.find(x=>x.date===today)||d.days[0]||{sunrise:"",sunset:""},c=d.current,a=activeAlerts(d,now),esc=escapeHTML;
  const r=rainState(d,now),daytime=Date.parse(day.sunset)-Date.parse(day.sunrise),mins=Number.isFinite(daytime)&&daytime>=0?Math.round(daytime/60000):null;
  const metrics=[["空气质量",displayNumber(c.aqi),c.aqiSeverity],["主要污染物",c.pollutant||"—",""],["湿度",percent(c.humidity),""],["风向风速",c.wind,""],["气压",displayNumber(c.pressure," hPa"),""],["能见度",displayNumber(c.vis," km"),""],["露点",degrees(c.dew),""],["阵风",displayNumber(c.gust," km/h"),""],["云量",percent(c.cloud),""],["紫外线",displayNumber(c.uv),""],["日预报降雨量",displayNumber(day.rain," mm"),""],["日预报降雪量",displayNumber(day.snow," mm"),""]];
  const old=d.observed&&now-d.observed>60*60000;
  const html=`<header><div class="eyebrow">${esc(gpsSlot(p)?locationStatus(p):"MSN 天气 · "+p.mode)}</div><h1>${esc(displayPlace(p,d))}</h1><div class="hero"><div class="temperature">${Number.isFinite(c.temp)?esc(degrees(c.temp)):"—"}<span>${Number.isFinite(c.temp)?"C":""}</span></div><div class="condition"><span class="hero-icon">${esc(skyGlyph(c.cap,c.symbol))}</span> ${esc(c.cap||"天气暂不可用")}</div></div><div class="hero-bottom"><span>最高 ${esc(degrees(day.high))} · 最低 ${esc(degrees(day.low))} · 体感 ${esc(degrees(c.feels))}</span><div class="actions"><button data-action="refresh">↻ 刷新</button><button data-action="settings">设置</button></div></div><div class="meta">${missing?"MSN 未返回有效天气":esc(d.provider||"MSN")+" · "+(result.cached?"缓存 · ":"")+(old?"较旧 · ":"")+esc(isoWithLocalOffset(d.observed,d.offset).replace("T"," "))}</div><p id="refreshStatus" class="status" aria-live="polite">${missing?esc(result.error||"暂无可用数据"):""}</p></header>
${Number.isFinite(c.aqi)?`<section class="aqi-card"><div class="section-title"><h2>空气质量</h2><small>MSN</small></div><strong style="font-size:22px">${esc(c.aqi)} · ${esc(c.aqiSeverity||"等级未提供")}</strong>${c.pollutant?`<p class="hint">主要污染物 ${esc(c.pollutant)}</p>`:""}</section>`:""}
${a.map(x=>`<details class="warning ${alertTone(x)}"><summary><span>⚠ ${esc(x.title)}</span><span class="muted">详情 ›</span></summary><div class="warning-body"><small>${esc(x.credit)} · ${esc(isoWithLocalOffset(x.start,d.offset).replace("T"," "))} 至 ${esc(isoWithLocalOffset(x.end,d.offset).replace("T"," "))}</small><p>${esc(x.guide)}</p></div></details>`).join("")}
<section id="rain"><div class="section-title"><h2>短时降水</h2><a class="text-link" href="${esc(mapURL(p,d))}">降水地图 ↗</a></div><div class="rain-state ${r.kind}"><span class="rain-icon">${r.kind==="dry"?"☁":r.kind==="rain"||r.kind==="partial"?"☂":"—"}</span><div><strong>${esc(r.title)}</strong><small>${esc(r.note)}</small></div></div>${r.n?`<div id="nowChart" class="now-chart"></div><div id="nowAxis" class="axis"></div><p id="nowValue" class="hint">相对强度 · 点按查看</p>`:""}</section>
<section id="hourly"><div class="section-title"><h2>逐小时天气</h2><select id="metric" aria-label="天气指标"><option value="temp">温度 °C</option><option value="pop">降雨概率 %</option><option value="rain">降雨量 mm</option><option value="snow">降雪量 mm</option><option value="feels">体感 °C</option><option value="wind">风速 km/h</option><option value="humidity">湿度 %</option><option value="uv">紫外线</option><option value="pressure">气压 hPa</option><option value="cloud">云量 %</option></select></div>${pastPanel(p,d)}<div id="dates" class="dates"></div><div id="dayStatus" class="status" aria-live="polite"></div><div id="hourValue" class="hour-value">选择小时查看详情</div><div id="hourList" class="hour-list"></div><p id="summary" class="hint"></p><a id="officialDay" class="text-link" href="${esc(day.link||pageURL(p))}">官方当日详情 ↗</a></section>
<section id="days"><div class="section-title"><h2>未来10天</h2><small>最低 / 最高</small></div><div id="dayRows"></div></section>
<section id="detail"><div class="section-title"><h2>今日指标</h2><small>MSN 实际数据</small></div><div class="metric-grid">${metrics.map(x=>`<div class="metric"><small>${esc(x[0])}</small><strong>${esc(x[1])}</strong>${x[2]?`<small>${esc(x[2])}</small>`:""}</div>`).join("")}</div></section>
<section><h2>日照与月相</h2><div class="sun-row"><div><small>日出</small><strong>${esc(day.sunrise.slice(11,16)||"—")}</strong></div><div class="sun-mid">☀<small>白昼 ${mins===null?"—":Math.floor(mins/60)+"时"+mins%60+"分"}</small></div><div><small>日落</small><strong>${esc(day.sunset.slice(11,16)||"—")}</strong></div></div><div class="line-row"><span>月相</span><b>${esc(day.moon||"—")}</b></div></section>
<section><h2>健康与活动</h2>${d.life.length?d.life.map(x=>`<details class="life"><summary><span>${esc(x.name)}</span><b>${esc(x.status)} ›</b></summary><p>${esc(x.summary)}</p></details>`).join(""):"MSN 未返回生活指数"}</section>
<footer>${a.length?"预警来源 MSN；请以官方预警为准。":"MSN 本次未返回可确认的有效预警，不代表没有预警。"}<br>天气来源 MSN · OSM 仅辅助地名解析 · 摄氏温度<br><a href="${esc(pageURL(p))}">官方天气 ↗</a> · <button data-action="settings">缓存与设置</button></footer>`;
  return {html,theme:weatherTheme(d,now),city:cityState(p,result,prefs),diag:diagnostics(p),days:d.days.filter(x=>x.date>=today).map(x=>({...x,glyph:skyGlyph(x.cap,x.symbol)})),hours:d.hours.map(x=>({...x,glyph:skyGlyph(x.cap,x.symbol)})),now,offset:d.offset,today,initial,rain:r,cache:cacheInfo(),map:mapURL(p,d),officialURL:pageURL(p)};
}
function detailHTML(p,result,initial="overview",prefs=loadPrefs()){
 const data=snapshotUI(p,result,initial,prefs);
 return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'"><title>MSN 天气 V3.2.4</title>
<style>
:root{color-scheme:dark;background:#101b25;color:#edf4f8;font:15px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;--muted:#a9bdca;--accent:#85d9da;--line:#2a3c49;--panel:#1a2936}*{box-sizing:border-box}body{margin:0;padding:max(112px,calc(env(safe-area-inset-top) + 74px)) 15px max(30px,env(safe-area-inset-bottom));}h1,h2,p{margin:0}button,select,a{-webkit-tap-highlight-color:transparent}button,select{font:inherit;color:inherit;background:#293b49;border:0;border-radius:10px;padding:9px 12px}button:disabled{opacity:.55}a{color:var(--accent);text-decoration:none}small,.muted,.meta,.eyebrow,.hint,.status{color:var(--muted);font-size:12px;line-height:1.5}header{padding:4px 7px 18px}h1{font-size:23px;letter-spacing:-.4px;margin:5px 0 4px}h2{font-size:16px;letter-spacing:.2px}.hero{display:flex;justify-content:space-between;align-items:center;padding:12px 0 10px}.temperature{font-size:70px;line-height:1;font-weight:500;letter-spacing:-5px}.temperature span{font-size:28px;letter-spacing:0;font-weight:400}.condition{font-size:15px;margin-top:6px;color:#d2e0e9}.hero-icon{font-size:60px;color:#c4d5de;padding-right:12px}.hero-bottom,.section-title,.actions,.line-row,.sun-row{display:flex;align-items:center;justify-content:space-between;gap:8px}.hero-bottom>span{font-size:12px;color:#b3c6d2}.actions{justify-content:flex-end}.actions button{font-size:12px;padding:9px 10px}.status:empty{display:none}.status{margin:7px 0}.warning{border-left:3px solid #a9bdca;background:#253542;border-radius:12px;margin:0 0 12px;padding:11px 12px}.warning.blue{border-color:#73b6ff;background:#1b3650}.warning.yellow{border-color:#e8ce76;background:#333321}.warning.orange{border-color:#ffad70;background:#392d23}.warning.red{border-color:#ff807f;background:#3d2630}summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:6px}summary::-webkit-details-marker{display:none}.warning-body{margin-top:8px}.warning-body p,.life p{font-size:13px;line-height:1.65;margin-top:5px}section{background:var(--panel);border:1px solid #2a3c49;border-radius:16px;padding:15px;margin-bottom:12px}.section-title{margin-bottom:12px}.text-link{font-size:12px;font-weight:600}.rain-state{display:flex;align-items:center;gap:10px}.rain-state strong{font-size:14px;font-weight:600;display:block}.rain-state small{display:block;margin-top:3px}.rain-icon{display:grid;place-items:center;width:34px;height:34px;border-radius:12px;background:#263f48;color:var(--accent);font-size:21px;flex:none}.rain-state.missing .rain-icon,.rain-state.expired .rain-icon{color:#a9bdca;background:#293742}.now-chart{display:flex;height:52px;align-items:flex-end;gap:2px;margin-top:13px;border-bottom:1px solid var(--line)}.now-chart button{min-width:3px;flex:1;height:100%;position:relative;border-radius:0;background:transparent;padding:0}.now-chart i{display:block;position:absolute;bottom:0;left:0;width:100%;background:#85d9da;border-radius:2px 2px 0 0}.now-chart i.missing{height:3px;background:none;border-bottom:1px dotted #8ba5b4}.axis{display:flex;justify-content:space-between;color:var(--muted);font-size:10px;margin:5px 0}.hint{margin:8px 0}.dates,.hour-list{display:flex;gap:5px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}.dates::-webkit-scrollbar,.hour-list::-webkit-scrollbar{display:none}.dates button{flex:0 0 46px;background:transparent;padding:7px 2px;border:1px solid transparent;font-size:12px;white-space:nowrap}.dates button.active{color:#a2eeed;border-color:#427675;background:#24434a}.dates button small{display:block;font-size:10px}.section-title select{font-size:12px;max-width:50%;padding:6px 8px}.hour-value{font-size:13px;font-weight:600;color:#d0e6ef;min-height:20px;margin:8px 0 5px}.hour-list{gap:0;padding:3px 0 5px}.hour{flex:0 0 53px;min-width:53px;background:none;border-right:1px solid #293e4d;border-radius:0;text-align:center;padding:6px 3px;font-size:12px;color:#dce9ef}.hour.active{background:#24434a;border-radius:8px}.hour-time{font-size:10px;color:var(--muted)}.hour-icon{display:block;font-size:18px;margin:6px 0 3px}.hour strong{font-size:14px;display:block}.hour-pop{font-size:10px;color:var(--accent);margin:2px 0 6px}.column-chart{position:relative;height:49px;margin:6px 10px 3px;border-bottom:1px solid #3d5360}.column-chart i{position:absolute;width:100%;left:0;background:#77c2d3;border-radius:4px 4px 0 0}.column-chart i.missing{height:3px!important;background:none;border-bottom:1px dotted #839fac}.hour-metric{font-size:10px;color:#9fdce1}.day{display:grid;grid-template-columns:45px 22px 48px 1fr 69px;align-items:center;gap:6px;width:100%;border-radius:0;background:none;border-bottom:1px solid var(--line);padding:11px 0;text-align:left;font-size:12px}.day:last-child{border-bottom:0}.day .pop{color:var(--accent);font-size:11px}.day .temps{text-align:right;color:#e8edf2;white-space:nowrap}.range{height:5px;border-radius:9px;background:#344753;position:relative}.range i{position:absolute;height:100%;background:linear-gradient(90deg,#7ec9dc,#efc58c);border-radius:9px}.metric-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}.metric{border-top:1px solid var(--line);padding:11px 1px;min-width:0;overflow-wrap:anywhere}.metric strong,.sun-row strong{display:block;font-size:16px;font-weight:550;margin-top:3px}.metric small{display:block}.sun-row{padding:15px 0 10px}.sun-mid{text-align:center;color:#e8c17c;font-size:28px}.sun-mid small{display:block}.line-row{border-top:1px solid var(--line);padding-top:10px}.life{border-top:1px solid var(--line);padding:11px 0}.life:first-of-type{margin-top:10px}.life b{font-size:12px;color:var(--accent);max-width:50%;text-align:right}footer{font-size:12px;line-height:1.7;color:var(--muted);padding:7px 4px}footer button{font-size:12px;background:none;color:var(--accent);padding:4px}.settings-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}.settings-head h1{font-size:23px}.cache-amount{font-size:30px;font-weight:600;margin:12px 0}.cache-track{height:7px;border-radius:8px;background:#344753;overflow:hidden}.cache-track i{height:100%;display:block;background:var(--accent)}.danger{background:#4a2b34;color:#ffb8bf}.confirm{margin-top:12px;border-top:1px solid var(--line);padding-top:12px}.confirm p{font-size:13px;margin:0 0 12px}.setting-actions{display:flex;gap:8px;flex-wrap:wrap}.settings-copy{margin:10px 0 12px;line-height:1.6;color:var(--muted);font-size:13px}[hidden]{display:none!important}@media(max-width:340px){body{padding-left:10px;padding-right:10px}.day{grid-template-columns:38px 19px 36px 1fr 59px;gap:4px}}
/* V3.2.4 · original atmospheric palette; no proprietary artwork */
:root{--muted:#e0e8ef;--accent:#a2e9e1;--line:rgba(228,244,255,.17);--panel:rgba(11,29,44,.52)}
html{background:#172d40}
body{padding:max(53px,calc(env(safe-area-inset-top) + 6px)) 16px calc(72px + env(safe-area-inset-bottom));min-height:100vh;background:transparent}
#sky{position:fixed;inset:0;z-index:-2;background:linear-gradient(150deg,var(--sky1,#263847),var(--sky2,#3a5161) 47%,var(--sky3,#182a38));overflow:hidden;pointer-events:none}
#sky:before{content:"";position:absolute;inset:-25%;background:radial-gradient(ellipse at 24% 32%,rgba(230,242,255,.23),transparent 30%),radial-gradient(ellipse at 70% 18%,rgba(220,234,247,.20),transparent 28%),radial-gradient(ellipse at 62% 56%,rgba(169,192,215,.12),transparent 35%);opacity:.7}
#sky:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,22,37,.14),rgba(7,22,37,.08) 40%,rgba(7,22,37,.35));pointer-events:none}
#sky[data-kind=clear]:before{background:radial-gradient(circle at 74% 19%,rgba(255,229,167,.65),rgba(255,232,174,.12) 9%,transparent 25%)}
#sky[data-night=true][data-kind=clear]:before{background:radial-gradient(circle at 74% 19%,rgba(230,239,255,.47),rgba(192,215,255,.08) 5%,transparent 19%)}
#sky[data-kind=fog]:before{background:linear-gradient(170deg,transparent 25%,rgba(229,242,247,.27) 48%,transparent 65%,rgba(229,242,247,.12))}
#skyCanvas{position:absolute;inset:0;width:100%;height:100%;opacity:.65}
header{text-shadow:0 2px 11px rgba(4,18,30,.48);padding:4px 4px 18px;text-align:center;min-height:215px;display:flex;flex-direction:column;align-items:center;justify-content:center}
.eyebrow{font-size:12px;letter-spacing:.3px;color:#d9e8f2}
h1{font-size:29px;font-weight:600;letter-spacing:.2px;overflow-wrap:anywhere;max-width:100%}
.hero{justify-content:center;gap:5px;padding:5px 0 2px;flex-direction:column}
.temperature{font-size:88px;font-weight:300;letter-spacing:-5px;line-height:1.05;display:inline-block}
.temperature span{font-size:25px;letter-spacing:0;vertical-align:top;line-height:2.4}
.hero-icon{font-size:24px;padding:0;color:#e4eef4}
.condition{font-size:17px;color:#fff;margin-top:2px}
.hero-bottom{flex-direction:column;gap:8px;margin-top:6px}
.hero-bottom>span{font-size:15px;color:#f4f8ff}
.meta{margin-top:8px;font-size:11px;color:#d7e2e9}
.actions button,.tool-btn{background:rgba(14,32,48,.48);border:1px solid var(--line);font-size:13px;border-radius:12px;padding:9px 13px}
section{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:16px;margin-bottom:14px;box-shadow:0 5px 15px rgba(0,0,0,.08);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.warning{background:rgba(19,43,62,.78)}
.hour{flex-basis:60px;min-width:60px;border-color:var(--line);padding:8px 4px}
.hour-icon{font-size:23px}.hour strong{font-size:16px}.hour-time,.hour-pop{font-size:11px}.hour-pop{color:#b3f4ee}
.dates button.active,.hour.active{background:rgba(128,201,205,.24);border-color:rgba(183,228,239,.4);color:white}
.range{background:rgba(9,23,38,.45)}.day{padding:14px 0;font-size:13px}
.metric-grid{gap:9px}.metric{padding:12px 10px;border:1px solid var(--line);border-radius:12px;background:rgba(13,31,46,.22)}
#bottomBar{position:fixed;z-index:5;bottom:calc(4px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(292px,calc(100% - 24px));height:48px;padding:2px 3px;display:flex;align-items:center;justify-content:space-between;gap:6px;background:rgba(12,29,45,.9);border:1px solid var(--line);border-radius:28px;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.nav-btn{background:rgba(130,178,199,.12);border:0;border-radius:50%;width:44px;height:44px;flex:0 0 44px;padding:0;display:grid;place-items:center;color:#fff}.nav-btn svg{width:20px;height:20px;pointer-events:none}.nav-btn path{stroke:currentColor;stroke-width:1.8;fill:none;stroke-linecap:round;stroke-linejoin:round}
.city-center{min-width:0;flex:1;text-align:center}
#dots{display:flex;overflow-x:auto;justify-content:center;align-items:center;max-width:100%;scrollbar-width:none;min-height:44px}
#dots button{flex:0 0 26px;padding:4px 0;background:none;border:0;font-size:10px;color:#9fb4c4;min-height:44px}
#dots button.active{color:#d5fff5;font-size:15px}
#dots.many{justify-content:flex-start}.city-row{display:flex;align-items:center;gap:7px;padding:12px 0;border-bottom:1px solid var(--line)}
.city-row:last-child{border-bottom:0}.city-choice{flex:1;text-align:left;min-width:0;background:transparent;padding:6px 0}.city-choice strong,.city-choice small{display:block;overflow-wrap:anywhere}.city-choice strong{font-size:16px}.city-tools{display:flex;gap:4px;flex:none}.city-tools button{padding:8px;min-height:35px;background:rgba(130,178,199,.15)}
#citySearch{display:flex;gap:7px;margin-bottom:12px}#cityQuery{min-width:0;flex:1;font:inherit;color:#fff;background:rgba(6,25,40,.52);border:1px solid var(--line);border-radius:12px;padding:12px}#cityQuery::placeholder{color:#cedce7}
.candidate{width:100%;text-align:left;background:rgba(130,178,199,.13);margin:4px 0;white-space:normal;overflow-wrap:anywhere}.candidate small{display:block}
#appStatus{position:fixed;bottom:calc(60px + env(safe-area-inset-bottom));left:16px;right:16px;z-index:6;text-align:center;background:#172c3f;color:#f4f8ff;padding:11px;border-radius:11px;font-size:13px;box-shadow:0 3px 12px #0003}
#appStatus:empty{display:none}#animationToggle{min-height:42px}.city-heading{margin-bottom:14px}
@media(prefers-reduced-motion:reduce){#sky:before{animation:none!important}#skyCanvas{display:none}}
@media(max-width:340px){body{padding-left:10px;padding-right:10px}.temperature{font-size:76px}#bottomBar{padding-left:3px;padding-right:3px}.city-tools button{padding:6px}}
#weatherPage header{padding:14px 0 24px;position:relative}
#weatherPage h1{font-weight:500;font-size:30px;margin:5px 0}
.temperature{font-size:clamp(84px,24vw,108px);font-weight:250;letter-spacing:-4px;font-variant-numeric:tabular-nums}
.temperature span{display:none}.hero-bottom{gap:15px}.actions button{border-radius:30px;padding:9px 22px;background:#10273b45;border-color:#ffffff30}
#weatherPage section{background:linear-gradient(148deg,rgba(27,54,75,.67),rgba(12,31,50,.77));box-shadow:inset 0 1px #ffffff0c,0 8px 24px #0715270e;border:1px solid #ffffff1c;border-radius:24px;padding:17px;-webkit-backdrop-filter:blur(18px)}
#weatherPage h2{font-size:16px;font-weight:600;letter-spacing:.3px}
.past{margin:10px 0 14px;border-block:1px solid #ffffff1c}.past summary{list-style:none;padding:13px 0;font-size:14px;font-weight:500}.past summary::-webkit-details-marker{display:none}.past summary span{float:right;color:#a4e5ec;font-size:13px}.past[open] summary span{font-size:0}.past[open] summary span:after{content:"收起";font-size:13px}
.reading{display:grid;grid-template-columns:1.65fr 1fr .7fr 1fr;gap:4px;align-items:center;font-size:13px;font-variant-numeric:tabular-nums;padding:10px 0;border-top:1px solid #ffffff12}.reading>*:nth-child(n+3){text-align:right}.reading b:last-child{color:#96e2ef}.legend{color:#b8ccda;font-size:12px}
#hourList{gap:4px}.hour{border:0;border-radius:16px;min-width:58px;flex-basis:58px;background:#ffffff06}.hour.active{background:#a0e9ff20}.column-chart i:not(.missing){width:42%;left:29%;border-radius:8px;background:linear-gradient(#9ce9ee,#67bcd678)}.column-chart{height:38px}.hour-metric{font-size:11px}
html,body,body *{touch-action:manipulation}
#cityQuery,.section-title select{font-size:16px}
#weatherPage section{-webkit-backdrop-filter:none;backdrop-filter:none}
</style></head><body><div id="sky" aria-hidden="true"><canvas id="skyCanvas"></canvas></div><main id="citiesPage" hidden><div class="settings-head"><h1>我的城市</h1><button data-action="back">返回天气</button></div><section><form id="citySearch"><input id="cityQuery" maxlength="100" placeholder="城市、区县、乡镇或英文" aria-label="地点名称" autocomplete="off"><button type="submit">搜索</button></form><p class="hint">MSN 优先；必要时 OSM 仅辅助地名解析。地名 © OpenStreetMap contributors。</p><p class="status" id="searchStatus" aria-live="polite"></p><div id="candidates"></div></section><section><div class="section-title"><h2>当前位置与收藏</h2><small>最多 20 个收藏</small></div><div id="cityList"></div><button id="saveCurrent" data-action="saveCurrent" hidden>收藏当前查看地点</button><p class="hint">第一项始终是自动定位；使用箭头调整收藏顺序。</p></section></main>
<main id="weatherPage">${data.html}</main><main id="settingsPage" hidden><div class="settings-head"><h1>缓存与设置</h1><button data-action="back">返回天气</button></div><section><h2>天气缓存</h2><div class="cache-amount" id="cacheAmount"></div><div class="cache-track"><i id="cacheFill"></i></div><p class="settings-copy" id="cacheCount"></p><div class="setting-actions"><button data-action="cacheInfo">检查用量</button><button class="danger" data-action="askClear">清除缓存</button></div><div id="confirmClear" class="confirm" hidden><p>仅清除 V3 脚本天气、地点与逐日缓存，不删除旧脚本、收藏或最后成功定位。</p><div class="setting-actions"><button class="danger" data-action="clear">确认清除</button><button data-action="cancelClear">取消</button></div></div><p class="status" id="cacheStatus" aria-live="polite"></p></section><section><h2>定位与网络诊断</h2><p class="settings-copy" id="diagText"></p><p class="settings-copy" id="historyText" style="white-space:pre-line"></p><div class="setting-actions"><button data-action="relocate">重新定位</button><button data-action="diagnostics">更新诊断</button><button data-action="exportDiagnostic">导出报告</button></div><p class="hint">最后成功坐标仅保存在本机；清理天气缓存不会清除。普通刷新不调用 GPS。</p></section><section><h2>外观与省电</h2><p class="settings-copy">动态背景仅在天气页前台运行，关闭后为静态渐变；图案不代表真实降水强度。</p><button id="animationToggle" data-action="animation">天气动画</button><p class="settings-copy">桌面组件预览</p><div class="setting-actions"><button data-action="previewSmall">小号</button><button data-action="previewMedium">中号</button><button data-action="previewLarge">大号</button></div><p class="settings-copy">也可打开独立 MSN 官方地图。</p><button data-action="mapInApp">应用内地图</button></section><section><h2>数据与版本</h2><p class="settings-copy">V3.2.4 · MSN 唯一天气源 · 本地缓存上限 20 MB。桌面更新时间由 iOS 决定。</p><a id="settingsMap" href="${escapeHTML(data.map)}">官方降水地图 ↗</a></section></main><div id="appStatus" aria-live="polite"></div><nav id="bottomBar" aria-label="城市与天气导航"><button class="nav-btn" data-action="map" aria-label="MSN 官方地图"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5l6-3 6 3 6-3v17l-6 3-6-3-6 3zM9 2v17M15 5v17"/></svg></button><div class="city-center"><div id="dots" aria-label="切换城市"></div></div><button class="nav-btn" data-action="cities" aria-label="管理城市"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/></svg></button></nav>
<p id="jsStatus" class="hint">正在初始化交互…</p>
<script>
let data=${safeJSON({...data,html:undefined})},selected=data.today,metric="temp",hourSelected=null,rows=[],queue=[],pending={},dayMemo={},currentPage="weather",savedScroll=0,seq=0;
const el=id=>document.getElementById(id),defs={temp:["温度","°C"],pop:["降雨概率","%"],rain:["降雨量"," mm"],snow:["降雪量"," mm"],feels:["体感","°C"],wind:["风速"," km/h"],humidity:["湿度","%"],uv:["紫外线",""],pressure:["气压"," hPa"],cloud:["云量","%"]};
function dom(tag,txt,cl){const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cl)e.className=cl;return e}
function val(v,u=""){return typeof v==="number"&&Number.isFinite(v)?String(Math.round(v*100)/100)+u:"—"}
const receipt=new Map();
function release(m){if(pending[m.key]===m.id)delete pending[m.key];queue=queue.filter(x=>x.id!==m.id);}
function send(m){
  const stateOp=["switchCity","refresh","relocate"].includes(m.type),k=stateOp?"weatherOp":m.type==="day"?"day:"+m.date:m.type;
  if(pending[k]||(m.type==="day"&&pending.weatherOp)||queue.length>=12)return false;
  m.id=++seq;m.key=k;m.deadline=Date.now()+(m.type==="relocate"?45000:stateOp?38000:30000);pending[k]=m.id;
  if(stateOp)queue.unshift(m);else queue.push(m);
  setTimeout(()=>{if(pending[k]===m.id){release(m);statusFor(m,"操作超时，已解除锁定，请再次点击");}},m.deadline-Date.now());
  return true;
}
window.take=()=>{for(const m of queue.slice())if(Date.now()>=m.deadline){release(m);statusFor(m,"操作超时，请重试");}return queue[0]||null;};
function statusFor(m,t){const e=el(m.type==="day"?"dayStatus":m.type==="refresh"?"refreshStatus":m.type==="searchCity"?"searchStatus":["cacheInfo","clear"].includes(m.type)?"cacheStatus":"appStatus");if(e)e.textContent=t;}
function renderDiag(d){if(!d)return;const lines=[d.location||"定位状态未知","上次成功："+(d.lastAt?new Date(d.lastAt).toLocaleString("zh-CN"):"无"),"定位精度："+(Number.isFinite(d.accuracy)?Math.round(d.accuracy)+" 米":"未提供")];for(const [name,v] of [["GPS",d.gps],["MSN",d.weather]])if(v)lines.push(name+"："+v.status+" · "+v.ms+" ms"+(v.detail?" · "+v.detail:""));lines.push("通信："+(d.bridge?.last||"未知")+" · 异常 "+(d.bridge?.errors||0)+" 次");el("diagText").textContent=lines.join(" ｜ ");el("historyText").textContent=(d.history||[]).map(h=>new Date(h.at).toLocaleString("zh-CN")+" · "+({entry:"进入详情",manual:"手动刷新",widget:"桌面调度",routine:"常规请求"}[h.reason]||h.reason)+" · "+h.status+" · "+h.ms+"ms").join("\\n")||"暂无刷新记录";}
function local(ts){return new Date(ts+data.offset*60000).toISOString().slice(11,16)}
function weekday(d){return d===data.today?"今天":"周"+"日一二三四五六"[new Date(d+"T00:00:00Z").getUTCDay()]}
function dateButtons(){const box=el("dates");box.replaceChildren();for(const d of data.days){const b=dom("button");b.dataset.date=d.date;b.dataset.action="date";b.className=d.date===selected?"active":"";b.append(dom("small",weekday(d.date)),dom("span",d.date.slice(5)));box.append(b)}}
function selectedRows(){const memo=dayMemo[selected];return memo?memo.hours:data.hours.filter(h=>h.date===selected&&(selected!==data.today||h.ts>=data.now-3600000))}
function renderHours(){rows=selectedRows();const list=el("hourList"),definition=defs[metric];list.replaceChildren();const day=data.days.find(x=>x.date===selected);el("summary").textContent=[day?.dayText,day?.nightText].filter(Boolean).join(" · ");el("officialDay").href=day?.link||data.officialURL;if(!rows.length){list.append(dom("p","暂无小时数据","hint"));el("hourValue").textContent="—";return;}const values=rows.map(h=>h[metric]).filter(v=>typeof v==="number"&&Number.isFinite(v));const min=metric==="pop"||metric==="humidity"||metric==="cloud"?0:Math.min(0,...values),max=["pop","humidity","cloud"].includes(metric)?100:Math.max(0,...values),span=max-min||1;
 for(const h of rows){const b=dom("button",undefined,"hour"),v=h[metric];b.dataset.hour=String(h.ts);b.dataset.action="hour";if(hourSelected===h.ts)b.classList.add("active");b.append(dom("div",h.local,"hour-time"),dom("span",h.glyph||"—","hour-icon"),dom("strong",val(h.temp,"°")),dom("div",val(h.pop,"%"),"hour-pop"));const chart=dom("div",undefined,"column-chart"),bar=dom("i");if(v==null){bar.className="missing";bar.style.bottom="0%";}else{bar.style.bottom=((Math.min(v,0)-min)/span*100)+"%";bar.style.height=Math.max(v===0?1:2,Math.abs(v)/span*100)+"%";}chart.append(bar);b.append(chart,dom("div",val(v,definition[1]),"hour-metric"));list.append(b)}
 const hour=rows.find(h=>h.ts===hourSelected)||rows[0];el("hourValue").textContent=hour.local+" · "+hour.cap+" · "+definition[0]+" "+val(hour[metric],definition[1]);const d=data.days.find(x=>x.date===selected);el("summary").textContent=[d?.dayText,d?.nightText].filter(Boolean).join(" · ");el("officialDay").href=d?.link||data.officialURL;}
function choose(date,request=true){if(request&&pending.weatherOp)return;if(!data.days.some(x=>x.date===date))return;selected=date;hourSelected=null;dateButtons();renderHours();const rows=selectedRows();el("dayStatus").textContent=dayMemo[date]?.stale?"旧缓存":rows.length?rows.length+" 小时预报":"";if(request&&date!==data.today&&rows.length<23&&!dayMemo[date]){el("dayStatus").textContent="正在获取 MSN 当日数据…";send({type:"day",date});}}
function renderDays(){const root=el("dayRows");root.replaceChildren();if(!data.days.length){root.append(dom("p","MSN 暂无有效未来预报","hint"));return;}const nums=data.days.flatMap(x=>[x.low,x.high]).filter(v=>typeof v==="number"),lo=Math.min(...nums),hi=Math.max(...nums),span=hi-lo||1;for(const d of data.days){const b=dom("button",undefined,"day");b.dataset.action="chooseDay";b.dataset.date=d.date;const range=dom("span",undefined,"range"),i=dom("i");if(Number.isFinite(d.low)&&Number.isFinite(d.high)&&Number.isFinite(lo)){i.style.left=Math.max(0,(d.low-lo)/span*100)+"%";i.style.width=Math.max(4,(d.high-d.low)/span*100)+"%";range.append(i)}b.append(dom("span",weekday(d.date)),dom("span",d.glyph||"—"),dom("span",val(d.pop,"%"),"pop"),range,dom("span",val(d.low,"°")+" / "+val(d.high,"°"),"temps"));root.append(b)}}
function renderRain(){const n=data.rain.n,root=el("nowChart");if(!n||!root)return;const max=Math.max(...n.rates.filter(v=>typeof v==="number"),0)||1;root.replaceChildren();n.rates.forEach((v,i)=>{const b=dom("button"),bar=dom("i");if(v==null)bar.className="missing";else bar.style.height=(v===0?1:Math.max(3,v/max*100))+"%";b.append(bar);b.onclick=()=>el("nowValue").textContent=local(n.ts+i*n.step*60000)+" · "+val(v)+"（相对强度）";root.append(b)});el("nowAxis").replaceChildren(dom("span",local(n.ts)),dom("span",local(n.ts+(n.rates.length-1)*n.step*60000)))}
function renderCache(c){if(!c)return;el("cacheAmount").textContent=c.mb.toFixed(2)+" / "+c.limit+" MB";el("cacheFill").style.width=Math.min(100,c.mb/c.limit*100)+"%";el("cacheCount").textContent=c.count+" 个缓存文件 · 此上限仅含脚本管理的数据";}
function init(){el("settingsMap").href=data.map;const s=el("metric");s.value=metric;if(data.days.length)choose(selected,false);else{el("hourList").replaceChildren(dom("p","MSN 暂无有效小时预报","hint"));el("dayRows").replaceChildren(dom("p","MSN 暂无有效未来预报","hint"));}renderDays();renderRain();renderCache(data.cache);renderCities();renderDiag(data.diag);paintSky();el("jsStatus").hidden=true}
function applyReply(r){if(r.diag){data.diag=r.diag;renderDiag(r.diag);}if(r.type==="diagnostics")return;if(r.type==="exportDiagnostic"){el("appStatus").textContent=r.error||r.message||"报告已生成";return;}if(cityReply(r))return;if(r.type==="day"){if(!r.error){dayMemo[r.date]={hours:r.hours,stale:r.stale};}if(r.date===selected){if(r.error)el("dayStatus").textContent="加载失败，点日期重试或打开官方详情";else choose(selected,false);}}else if(r.type==="refresh"){if(r.error){el("refreshStatus").textContent="刷新失败 · "+r.error+"（保留当前页面，可重试）";el("appStatus").textContent="刷新失败，可再次点击";}else{el("appStatus").textContent="";const prev=selected;const scroll=window.scrollY;const keepPast=document.querySelector?.(".past")?.open;data=r.snapshot;if(r.diag)data.diag=r.diag;dayMemo={};el("weatherPage").innerHTML=data.html;if(keepPast&&document.querySelector(".past"))document.querySelector(".past").open=true;selected=data.days.some(x=>x.date===prev)?prev:data.today;init();if(currentPage==="weather")window.scrollTo(0,scroll);el("refreshStatus").textContent=r.warning?"刷新未成功，已保留缓存":r.skipped?"刚刚已刷新或尝试刷新":r.stored===false?"天气已取回，缓存写入失败":r.cached?"已保留较新缓存":"已更新";const msg=el("refreshStatus").textContent;setTimeout(()=>{if(el("refreshStatus").textContent===msg)el("refreshStatus").textContent="";},3500);}}else{if(r.cache){data.cache=r.cache;renderCache(r.cache)}el("confirmClear").hidden=true;el("cacheStatus").textContent=r.error||r.message||"已检查";}}
window.receive=function(r){
  if(receipt.has(r.id))return receipt.get(r.id);
  const m=queue.find(x=>x.id===r.id&&x.key===r.key);
  if(!m||pending[r.key]!==r.id||Date.now()>=m.deadline){if(m){release(m);statusFor(m,"操作超时，请重试");}return "expired";}
  release(m);receipt.set(r.id,"applied");if(receipt.size>40)receipt.delete(receipt.keys().next().value);
  const previous=data;try{applyReply(r);}catch(e){statusFor(m,"页面更新异常，已解除锁定；可再次刷新");if(r.snapshot&&data===previous){receipt.set(r.id,"expired");return "expired";}}
  return "applied";
};
window.autoReceive=function(r){
  if(pending.weatherOp)return "expired";
  if(r.snapshot&&r.snapshot.city.active!==data.city.active)return "expired";
  try{applyReply(r);return "applied";}catch(e){return "expired";}
};
let skyFrame=0,skyTimer=0,skyStamp=0,skyParticles=[],skyW=0,skyH=0,swipeStart=null;
function animationAllowed(){return data.city?.animation!==false&&!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)&&!document.hidden&&currentPage==="weather";}
function stopSky(){if(skyTimer)window.clearTimeout(skyTimer);skyTimer=0;if(skyFrame&&window.cancelAnimationFrame)window.cancelAnimationFrame(skyFrame);skyFrame=0;const canvas=el("skyCanvas");if(canvas?.getContext){const ctx=canvas.getContext("2d");if(ctx)ctx.clearRect(0,0,canvas.width,canvas.height);}}
function paintSky(){
  stopSky();const theme=data.theme,sky=el("sky");if(!sky||!theme)return;
  if(Number.isFinite(theme.rise)&&Number.isFinite(theme.set)&&theme.set>theme.rise){const now=Date.now();if(Math.abs(now-theme.rise)<24*3600000){theme.night=now<theme.rise||now>=theme.set;theme.colors=theme.night?theme.nightColors:theme.dayColors;}}
  theme.colors.forEach((c,i)=>sky.style.setProperty("--sky"+(i+1),c));sky.dataset.kind=theme.kind;sky.dataset.night=String(theme.night);sky.dataset.animate=String(animationAllowed());
  const canvas=el("skyCanvas"),kind=theme.kind;
  if(!animationAllowed()||!canvas?.getContext||!window.requestAnimationFrame||!["rain","snow","thunder","clear"].includes(kind)||(kind==="clear"&&!theme.night))return;
  skyW=Math.max(1,Math.min(window.innerWidth||390,600));skyH=Math.max(1,Math.min(window.innerHeight||800,1100));canvas.width=skyW;canvas.height=skyH;
  const ctx=canvas.getContext("2d");if(!ctx)return;
  const count=kind==="snow"?24:kind==="clear"?22:28;
  skyParticles=Array.from({length:count},()=>({x:Math.random()*skyW,y:Math.random()*skyH,v:1+Math.random()*2,r:1+Math.random()*1.5}));
  skyStamp=-1000;
  function frame(t){if(!animationAllowed()){stopSky();return;}if(t-skyStamp>=95){skyStamp=t;ctx.clearRect(0,0,skyW,skyH);
    for(const p of skyParticles){if(kind==="clear"){ctx.fillStyle="rgba(220,235,255,.7)";ctx.fillRect(p.x,p.y,p.r,p.r);continue;}
      if(kind==="snow"){ctx.fillStyle="rgba(245,251,255,.65)";ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fill();p.y+=p.v;p.x+=.5;}
      else{ctx.strokeStyle="rgba(175,221,245,.36)";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x-3,p.y+9+p.v*4);ctx.stroke();p.y+=p.v*7;p.x-=2;}
      if(p.y>skyH+15){p.y=-15;p.x=Math.random()*skyW;}if(p.x<0)p.x=skyW;else if(p.x>skyW)p.x=0;
    }}skyFrame=0;if(kind==="clear")return;
    skyTimer=window.setTimeout(()=>{skyTimer=0;if(animationAllowed())skyFrame=window.requestAnimationFrame(frame);},135);}
  skyFrame=window.requestAnimationFrame(frame);
}
function cityButton(label,action,id,title){const b=dom("button",label);b.type="button";b.dataset.action=action;if(id)b.dataset.city=id;b.setAttribute("aria-label",title||label);return b}
function renderCities(){
  if(!data.city)return;const root=el("cityList"),dots=el("dots");root.replaceChildren();dots.replaceChildren();
  dots.classList.toggle("many",data.city.cities.length>7);
  for(const c of data.city.cities){
    const b=cityButton(c.id==="gps"?"➤":"●","switchCity",c.id,c.name);b.className=c.id===data.city.active?"active":"";if(c.id===data.city.active)b.setAttribute("aria-current","true");dots.append(b);
    const row=dom("div",undefined,"city-row"),choice=cityButton("","switchCity",c.id,c.name);choice.className="city-choice";
    choice.append(dom("strong",(c.id===data.city.active?"✓ ":"")+c.name),dom("small",c.label));row.append(choice);
    if(c.id!=="gps"&&!c.temporary){const tools=dom("div",undefined,"city-tools");tools.append(cityButton("↑","moveUp",c.id,"上移 "+c.name),cityButton("↓","moveDown",c.id,"下移 "+c.name),cityButton("×","removeCity",c.id,"删除 "+c.name));row.append(tools);}
    root.append(row);
  }
  if(data.city.cities.length>7)dots.scrollLeft=Math.max(0,data.city.cities.findIndex(c=>c.id===data.city.active)*26-dots.clientWidth/2);
  el("saveCurrent").hidden=!data.city.canSave;el("animationToggle").textContent=data.city.animation?"天气动画：开启":"天气动画：关闭";
}
function page(name){
  if(currentPage==="weather")savedScroll=window.scrollY;
  currentPage=name;if(!pending.weatherOp)el("appStatus").textContent="";el("weatherPage").hidden=name!=="weather";el("settingsPage").hidden=name!=="settings";el("citiesPage").hidden=name!=="cities";
  window.scrollTo(0,name==="weather"?savedScroll:0);paintSky();
}
function changeCity(id){
  if(!id)return;if(id===data.city.active){page("weather");if(id==="gps"&&!pending.weatherOp){el("appStatus").textContent="正在重新定位…";send({type:"relocate"});}return;}
  if(pending.weatherOp){el("appStatus").textContent="正在处理天气，请稍候";return;}
  el("appStatus").textContent="正在获取该地点 MSN 天气…";send({type:"switchCity",city:id});
}
function renderCandidates(list,token){const root=el("candidates");root.replaceChildren();list.forEach((c,i)=>{const b=cityButton("","addCandidate",String(i),"收藏 "+c.label);b.dataset.token=String(token);b.className="candidate";b.append(dom("strong",c.shortName||c.label),dom("small",c.label+" · "+(c.geoSource||"坐标")));root.append(b)});}
function cityReply(r){
  if(r.type==="searchCity"){el("searchStatus").textContent=r.error||"请选择要收藏的地点";if(!r.error)renderCandidates(r.candidates,r.token);return true;}
  if(!["switchCity","relocate","addCandidate","removeCity","moveCity","saveCurrent","animation","map","mapInApp","previewSmall","previewMedium","previewLarge"].includes(r.type))return false;
  el("appStatus").textContent=r.error||r.message||"";if(r.message&&!r.error){const msg=r.message;setTimeout(()=>{if(el("appStatus").textContent===msg)el("appStatus").textContent="";},3500);}if(r.error)return true;
  if(r.snapshot){const keepPast=document.querySelector?.(".past")?.open;data=r.snapshot;if(r.diag)data.diag=r.diag;selected=data.today;hourSelected=null;dayMemo={};el("weatherPage").innerHTML=data.html;savedScroll=0;window.scrollTo(0,0);init();page("weather");}
  else if(r.city){data.city=r.city;renderCities();paintSky();}
  if(r.type==="addCandidate"){el("candidates").replaceChildren();el("searchStatus").textContent="已收藏，点击列表切换";el("cityQuery").value="";}
  return true;
}
document.addEventListener("submit",e=>{if(e.target.id!=="citySearch")return;e.preventDefault();if(pending.searchCity)return;const q=el("cityQuery").value.trim();if(!q)return;el("candidates").replaceChildren();el("searchStatus").textContent="正在搜索地点…";send({type:"searchCity",query:q});});
document.addEventListener("dblclick",e=>{if(e.cancelable&&!e.target.closest("input,textarea,select,[contenteditable]"))e.preventDefault();},{passive:false});
document.addEventListener("touchstart",e=>{if(currentPage!=="weather"||e.touches.length!==1||e.target.closest("button,a,select,input,.dates,.hour-list,.now-chart")){swipeStart=null;return;}const t=e.touches[0];swipeStart={x:t.clientX,y:t.clientY};},{passive:true});
document.addEventListener("touchend",e=>{if(!swipeStart||!e.changedTouches.length)return;const t=e.changedTouches[0],dx=t.clientX-swipeStart.x,dy=t.clientY-swipeStart.y;swipeStart=null;if(Math.abs(dx)<65||Math.abs(dx)<Math.abs(dy)*1.5)return;const cs=data.city.cities,i=cs.findIndex(c=>c.id===data.city.active);if(cs[i+(dx<0?1:-1)])changeCity(cs[i+(dx<0?1:-1)].id);},{passive:true});
document.addEventListener("touchcancel",()=>{swipeStart=null;});
if(window.setInterval)window.setInterval(()=>{if(currentPage==="weather"&&!document.hidden&&Number.isFinite(data.theme?.rise)&&Number.isFinite(data.theme?.set)){const t=Date.now(),night=t<data.theme.rise||t>=data.theme.set;if(night!==data.theme.night&&Math.abs(t-data.theme.rise)<86400000)paintSky();}},60000);
document.addEventListener("visibilitychange",paintSky);if(window.addEventListener){window.addEventListener("resize",paintSky);window.addEventListener("pagehide",stopSky);window.addEventListener("pageshow",e=>{if(e.persisted)paintSky();});}

document.addEventListener("change",e=>{if(e.target.id==="metric"){metric=e.target.value;renderHours()}});
document.addEventListener("click",e=>{const b=e.target.closest("[data-action]");if(!b)return;const a=b.dataset.action;if(a==="cities"){page("cities");renderCities();}else if(a==="switchCity"){changeCity(b.dataset.city);}else if(a==="addCandidate"){send({type:"addCandidate",index:Number(b.dataset.city),token:Number(b.dataset.token)});}else if(a==="removeCity"){send({type:"removeCity",city:b.dataset.city});}else if(a==="moveUp"||a==="moveDown"){send({type:"moveCity",city:b.dataset.city,delta:a==="moveUp"?-1:1});}else if(a==="saveCurrent"){send({type:"saveCurrent"});}else if(a==="relocate"){if(!pending.weatherOp){el("appStatus").textContent="正在重新定位…";send({type:"relocate"});}}else if(a==="diagnostics"){send({type:"diagnostics"});}else if(a==="exportDiagnostic"){send({type:"exportDiagnostic"});}else if(a==="animation"){send({type:"animation",enabled:!data.city.animation});}else if(a==="map"){send({type:"map"});}else if(a==="mapInApp"){send({type:"mapInApp"});}else if(/^preview/.test(a)){send({type:a});}else if(a==="date"||a==="chooseDay"){choose(b.dataset.date);if(a==="chooseDay")el("hourly").scrollIntoView({behavior:"smooth"})}else if(a==="hour"){hourSelected=Number(b.dataset.hour);const h=rows.find(x=>x.ts===hourSelected);if(h){el("hourValue").textContent=h.local+" · "+h.cap+" · "+defs[metric][0]+" "+val(h[metric],defs[metric][1]);el("hourList").querySelectorAll(".hour").forEach(x=>x.classList.toggle("active",Number(x.dataset.hour)===hourSelected));}}else if(a==="settings"){page("settings");el("confirmClear").hidden=true;renderCache(data.cache);window.scrollTo(0,0);send({type:"cacheInfo"});}else if(a==="back"){page("weather")}else if(a==="askClear"){el("confirmClear").hidden=false}else if(a==="cancelClear"){el("confirmClear").hidden=true}else if(a==="clear"){el("confirmClear").hidden=true;el("cacheStatus").textContent="正在清理…";send({type:"clear"});}else if(a==="cacheInfo"){el("cacheStatus").textContent="正在检查…";send({type:"cacheInfo"});}else if(a==="refresh"){if(!pending.weatherOp){el("refreshStatus").textContent="正在获取 MSN 天气…";send({type:"refresh"});}}});
init();if(data.initial==="rain")el("rain").scrollIntoView();if(data.initial==="days")el("days").scrollIntoView();if(data.initial==="detail")el("detail").scrollIntoView();
</script></body></html>`;
}
async function showDetail(p,result,view,auto=false){
  let prefs=loadPrefs(),candidates=[],token=0;
  const w=new WebView();
  w.shouldAllowRequest=req=>{const url=safeMSN(req.url||"");if(url){Safari.open(url);return false;}return true;};
  await w.loadHTML(detailHTML(p,result,view,prefs).replace('id="refreshStatus" class="status" aria-live="polite"></p>',auto?'id="refreshStatus" class="status" aria-live="polite">正在后台检查天气…</p>':'id="refreshStatus" class="status" aria-live="polite"></p>'));
  let closed=false,idle=0,failed=0,outbox=null,generation=0,autoResult=null;
  const presented=w.present(true).then(()=>{closed=true;},e=>{closed=true;console.log(errorText(e));});
  // 单一串行桥接。前端队列 peek；回执确认后才提交当前城市，防止迟到响应错写。
  const evalShort=code=>timeout(w.evaluateJavaScript(code,false),4000,"详情通信超时");
  if(auto){
    const target=p,gen=generation;
    weather(target,false,"entry").then(next=>{if(!closed&&generation===gen)autoResult={next,gen};},e=>{if(!closed&&generation===gen)autoResult={error:errorText(e),gen};});
  }
  const safeResult=async(target,force=false)=>{try{return await weather(target,force);}catch(e){return {data:null,cached:false,error:errorText(e)};}};
  const markBridge=(status)=>{DIAG.bridge={errors:DIAG.bridge.errors,last:status};};
  async function process(m){
    let reply={type:m.type,key:m.key,date:m.date,id:m.id},nextState=null;
    try{
      if(m.type==="day"){const day=result.data?.days.find(x=>x.date===m.date);if(!day)throw Error("日期无效");const h=await dayHours(p,day);reply={...reply,hours:h.hours.map(x=>({...x,glyph:skyGlyph(x.cap,x.symbol)})),stale:!!h.stale};}
      else if(m.type==="refresh"){
        // 仅请求当前页面坐标的天气；任何定位操作均从这里移除。
        generation++;autoResult=null;const next=await weather(p,true,"manual");nextState={p,result:next};reply={...reply,snapshot:snapshotUI(p,next,view,prefs),cached:next.cached,stored:next.stored,warning:next.error||null};
      }
      else if(m.type==="searchCity"){candidates=[];token++;candidates=await searchCities(m.query);reply.candidates=candidates;reply.token=token;}
      else if(m.type==="addCandidate"){if(m.token!==token||!Number.isInteger(m.index)||!candidates[m.index])throw Error("候选已失效，请重搜");prefs=addFavorite(prefs,candidates[m.index]);reply.city=cityState(p,result,prefs);reply.message="已收藏地点";}
      else if(m.type==="saveCurrent"){if(gpsSlot(p))throw Error("当前位置已固定在首位");const record={...p,label:result.data?.label||p.label,shortName:displayPlace(p,result.data)};prefs=addFavorite(prefs,record);reply.city=cityState(p,result,prefs);reply.message="已收藏当前地点";}
      else if(m.type==="removeCity"||m.type==="moveCity"){prefs=updatePrefs(prefs,m.type==="removeCity"?"remove":"move",m.city,m.delta);reply.city=cityState(p,result,prefs);reply.message=m.type==="removeCity"?"已移除收藏":"已调整顺序";}
      else if(m.type==="animation"){prefs=updatePrefs(prefs,"animation",m.enabled);reply.city=cityState(p,result,prefs);}
      else if(m.type==="switchCity"||m.type==="relocate"){
        generation++;autoResult=null;const target=m.type==="relocate"||m.city==="gps"?await locateGPS(true):prefs.cities.find(c=>cityID(c)===m.city);
        if(!target)throw Error("城市已删除或未收藏");
        const next=await safeResult(target);
        nextState={p:target,result:next};
        reply.snapshot=snapshotUI(target,next,"overview",prefs);
        reply.message=next.data?(gpsSlot(target)&&target.locationState!=="fresh"?locationStatus(target):""):"该地点暂无 MSN 数据，可刷新重试";
      }
      else if(m.type==="map"){Safari.open(mapURL(p,result.data));}
      else if(m.type==="mapInApp"){await timeout(Safari.openInApp(mapURL(p,result.data),false),25000,"地图页面仍在打开，请返回后重试");}
      else if(["previewSmall","previewMedium","previewLarge"].includes(m.type)){const family=m.type.slice(7).toLowerCase();const widget=result.data?render(p,result,family,view):errorWidget(p,new Error(result.error));await timeout(widget["present"+m.type.slice(7)](),25000,"预览仍在打开，请返回后重试");}
      else if(m.type==="cacheInfo"){reply.cache=cacheInfo();}
      else if(m.type==="clear"){let removed=0;for(const x of cacheEntries()){FM.remove(x.path);removed++;}reply.cache=cacheInfo();reply.message="已清理 "+removed+" 个缓存文件";}
      else if(m.type==="exportDiagnostic"){await exportDiagnostic(p);reply.message="诊断报告已生成";}
      else if(m.type!=="diagnostics")throw Error("未知操作");
    }catch(e){reply.error=errorText(e);nextState=null;}
    markBridge("通信正常");reply.diag=diagnostics(nextState?.p||p);
    return {reply,nextState};
  }
  try{
    while(!closed){
      await new Promise(resolve=>Timer.schedule(failed?Math.min(2500,650+failed*350):outbox||autoResult?180:idle>=10?1050:500,false,resolve));
      if(closed)break;
      try{
        // 未收到回执时只重发同一响应，不重复执行收藏/清理/网络请求。
        if(!outbox){
          const m=await evalShort("typeof window.take === 'function' ? window.take() : null");
          if(closed)break;
          if(!m){
            idle++;if(autoResult&&autoResult.gen===generation){const a=autoResult;
              const r={type:"refresh",error:a.error||null,cached:a.next?.cached,skipped:a.next?.skipped,stored:a.next?.stored,warning:a.next?.error||null,diag:diagnostics(p),snapshot:a.next?snapshotUI(p,a.next,view,prefs):null};
              const ack=await evalShort("window.autoReceive("+safeJSON(r)+")");
              if(ack==="applied"&&a.next)result=a.next;
              autoResult=null;
            }
            failed=0;continue;
          }
          idle=0;if(Number.isFinite(m.deadline)&&Date.now()>=m.deadline)outbox={reply:{type:m.type,key:m.key,id:m.id,error:"操作已超时"},nextState:null};
          else outbox=await process(m);
        }
        if(closed)break;
        const ack=await evalShort("window.receive("+safeJSON(outbox.reply)+")");
        if(ack!=="applied"&&ack!=="expired")throw Error("未收到页面确认");
        if(ack==="applied"&&outbox.nextState){p=outbox.nextState.p;result=outbox.nextState.result;}
        outbox=null;failed=0;markBridge("通信正常");
      }catch(e){
        failed++;DIAG.bridge={errors:DIAG.bridge.errors+1,last:"暂时中断，自动重试"};
        if(failed===1||failed%10===0)console.log("天气交互重试："+errorText(e));
        // 保留 outbox，下一轮自动重试，不退出桥接循环。
      }
    }
  }finally{await presented;}
}

async function main(){
  let p={lat:SETTINGS.defaultLat,lon:SETTINGS.defaultLon,mode:"默认"},w;
  const family=config.widgetFamily||SETTINGS.previewSize,view=options().view;
  try{
    prune();p=await chooseLocation();
    const detail=config.runsInApp&&!config.runsInWidget&&!["preview","map"].includes(args.queryParameters?.action);
    let result;
    if(detail){const old=sharedWeather(p);result=old?{data:old,cached:true}:{data:null,cached:false,error:"正在获取 MSN 天气…"};}
    else try{result=await weather(p,false,config.runsInWidget?"widget":"routine");}catch(e){result={data:null,cached:false,error:errorText(e)};}
    w=result.data?render(p,result,family,view):errorWidget(p,new Error(result.error));
    Script.setWidget(w);
    if(config.runsInApp&&!config.runsInWidget){
      const action=args.queryParameters?.action;
      if(action==="preview"){const size=["small","medium","large"].includes(args.queryParameters?.family)?args.queryParameters.family:family;const v=result.data?render(p,result,size,view):w;await v["present"+size[0].toUpperCase()+size.slice(1)]();}
      else if(action==="map")await Safari.openInApp(mapURL(p,result.data),false);
      else await showDetail(p,result,view,true);
    }
  }catch(e){
    console.log(String(e));w=errorWidget(p,e);Script.setWidget(w);if(config.runsInApp&&!config.runsInWidget){const a=new Alert();a.title="天气暂不可用";a.message=String(e);a.addAction("打开 MSN");a.addCancelAction("关闭");if(await a.presentAlert()===0)Safari.open(pageURL(p));}
  }
  Script.complete();
}
await main();
