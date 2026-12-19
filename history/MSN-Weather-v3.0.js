// Public source snapshot: privacy-safe city example; public Nominatim disabled.
// MSN 天气 V3.0 · Scriptable 中文小组件
// 2026-12-18：采用 MSN 公共天气网页内嵌的 JSON，不使用第三方天气 API。
// Parameter 支持城市/区县/乡镇/街道名、英文、auto、fixed 或 纬度,经度。
const SETTINGS = {
  autoLocation: true,
  defaultLat: 39.9042,
  defaultLon: 116.4074,
  defaultName: "北京市",
  refreshMinutes: 30,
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
function timeout(p, ms) {
  return new Promise((resolve,reject) => {
    let timer = Timer.schedule(ms, false, () => reject(new Error("定位超时")));
    p.then(v => { timer.invalidate(); resolve(v); }, e => { timer.invalidate(); reject(e); });
  });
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
  const html=await req.loadString();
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
  const json=await req.loadJSON();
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
async function manualInput() {
  const a=new Alert();
  a.title="MSN 天气 V3.0";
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
  if(manual&&!param&&!qp.action)param=await manualInput();
  const token=param.toLowerCase();
  if(token==="fixed"||token==="默认"||!SETTINGS.autoLocation&&!param)return {...home,mode:"固定"};
  if(param&&!["auto","自动","自动定位","gps"].includes(token)) {
    const m=param.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if(m) {
      if(!coordsValid(Number(m[1]),Number(m[2])))throw new Error("经纬度超出范围");
      return {lat:Number(m[1]),lon:Number(m[2]),label:"指定位置",mode:"固定",shortName:qp.action?String(qp.label||"").slice(0,100):"",geoSource:qp.action&&qp.geo==="osm"?"OSM":""};
    }
    return await resolvePlace(param,(manual&&!qp.action)||qp.choose==="1");
  }
  try {
    Location.setAccuracyToKilometer();
    const loc=config.runsInWidget?await timeout(Location.current(),8000):await Location.current();
    if(!coordsValid(loc.latitude,loc.longitude))throw new Error("定位无效");
    return {lat:loc.latitude,lon:loc.longitude,label:SETTINGS.defaultName,mode:"定位"};
  }catch(e){console.log("定位失败，使用北京："+e);return {...home,mode:"定位失败 · 默认"};}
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
    "?place="+encodeURIComponent(p.lat+","+p.lon)+"&action="+action+"&view="+view+(p.shortName?"&label="+encodeURIComponent(p.shortName):"")+(p.geoSource==="OSM"?"&geo=osm":"");
}
function cacheEntries(){
  if(!FM.fileExists(DIR))return [];
  return FM.listContents(DIR).filter(n=>/^(place|weather|day|retry)-[a-z0-9_.-]+\.json$/i.test(n)).map(n=>{
    const path=FM.joinPath(DIR,n);return {path,kb:FM.fileSize(path),mtime:Number(FM.modificationDate(path))||0};
  }).filter(x=>Number.isFinite(x.kb)&&x.kb>=0).sort((a,b)=>a.mtime-b.mtime);
}
function prune(reserveKB=0,except=""){
  const list=cacheEntries();let total=list.reduce((a,x)=>a+x.kb,0);
  const limit=SETTINGS.cacheMB*1000;
  for(const x of list){
    if(total+reserveKB<=limit)break;
    if(x.path===except)continue;
    FM.remove(x.path);total-=x.kb;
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
function safeMSN(url){
  // 仅允许公开 MSN weather 链接；移除追踪 ID，不使用私有密钥。
  const s=String(url||"").replace(/&amp;/g,"&");
  if(!/^https:\/\/(?:www\.)?msn\.(?:com|cn)\/(?:[a-z]{2}-[a-z]{2}\/)?weather(?:[/?#]|$)/i.test(s))return "";
  return s.replace(/([?&])(?:cvid|ocid|alertid)=[^&#]*/gi,"$1").replace(/\?&+/,"?").replace(/&&+/g,"&").replace(/[?&]$/,"");
}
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
  return {version:3,lat:p.lat,lon:p.lon,fetchedAt,observed,offset,label:[l.subRegion||l.region,l.locality].filter(Boolean).join("·")||str(l.displayName)||"指定地点",
    provider:str(r.provider?.name),current:{temp:numeric(c.temp),feels:numeric(c.feels),cap:str(c.cap),symbol:str(c.symbol),humidity:probability(c.rh),
    wind:str(c.pvdrWindDir)+" "+(numeric(c.windSpd)??"—")+" "+str(u.speed),gust:numeric(c.windGust),dew:numeric(c.dewPt),pressure:numeric(c.baro),vis:numeric(c.vis),cloud:probability(c.cloudCover),
    uv:numeric(c.uv),aqi:numeric(c.aqi),aqiSeverity:str(c.aqiSeverity),pollutant:str(c.primaryPollutant),aqiTime:str(c.aqiValidTime)},days,hours,nowcast,alerts,life,map};
}
function validSnapshot(d,p,now=Date.now()){
  return d?.version===3&&coordsValid(d.lat,d.lon)&&distance(p,d)<0.03&&d.current&&Array.isArray(d.days)&&Array.isArray(d.hours)&&Number.isFinite(d.fetchedAt)&&d.fetchedAt<=now+60000&&now-d.fetchedAt<SETTINGS.cacheHours*3600000&&now-d.observed<SETTINGS.cacheHours*3600000;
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
  const q=new Request(url);q.headers={"User-Agent":UA,"Accept-Language":"zh-CN,zh;q=0.9","Accept":"text/html,application/xhtml+xml"};q.timeoutInterval=15;
  const h=await q.loadString();if(q.response?.statusCode!==200)throw new Error("MSN HTTP "+q.response?.statusCode);return h;
}
async function weather(p,force=false){
  const path=cacheFile(p),old=readJSON(path),valid=validSnapshot(old,p);
  if(valid&&!force&&Date.now()-old.fetchedAt<SETTINGS.refreshMinutes*60000)return {data:old,cached:true};
  const retry=FM.joinPath(DIR,"retry-"+placeKey(p)+".json"),r=readJSON(retry);
  if(!force&&r?.until>Date.now()){if(valid)return {data:old,cached:true};throw new Error("MSN 暂时不可用，稍后重试");}
  try{
    const d=parseMSN(await fetchHTML(pageURL(p)),p);writeBounded(path,d);
    if(FM.fileExists(retry))FM.remove(retry);return {data:d,cached:false};
  }catch(e){
    const count=Math.min(5,(r?.count||0)+1);writeBounded(retry,{count,until:Date.now()+Math.min(120,5*2**count)*60000});
    if(valid)return {data:old,cached:true};throw e;
  }
}
async function dayHours(p,day){
  const path=FM.joinPath(DIR,"day-"+placeKey(p)+"-"+day.date+".json"),old=readJSON(path);
  if(old?.date===day.date&&Date.now()-old.fetchedAt<3600000&&old.fetchedAt<=Date.now()+60000&&Array.isArray(old.hours))return old;
  if(!day.link)throw new Error("MSN 未返回该日链接");
  try{
    const d=parseMSN(await fetchHTML(day.link),p,Date.now(),true),hours=d.hours.filter(h=>h.date===day.date);
    if(!hours.length)throw new Error("MSN 未返回该日小时数据");
    const result={date:day.date,hours,fetchedAt:d.fetchedAt,observed:d.observed};writeBounded(path,result);return result;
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
function baseWidget(p) {
  const w=new ListWidget(); w.setPadding(9,12,8,12);
  const g=new LinearGradient(); g.colors=[fg(COLOR.bg1),fg(COLOR.bg2)];g.locations=[0,1];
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
  const w=baseWidget(p),today=isoWithLocalOffset(Date.now(),d.offset).slice(0,10),ds=d.days.filter(x=>x.date>=today),day=ds[0],cur=d.current;
  const n=freshNowcast(d),alerts=activeAlerts(d);
  const header=stack(w);text(header,p.shortName||d.label,12,COLOR.primary,true);header.addSpacer();
  text(header,(cached||Date.now()-d.observed>60*60000?"旧/缓存 ":"MSN ")+isoWithLocalOffset(d.observed,d.offset).slice(11,16),9,cached?COLOR.accent:COLOR.muted);
  w.url=localLink(p,"detail",view);header.url=w.url;
  if(p.mode.includes("失败")){text(w,"定位失败 · 默认北京",9,COLOR.accent);w.addSpacer(2);}
  if(p.geoSource==="OSM")text(w,"地名 © OpenStreetMap",8,COLOR.muted);
  if(alerts.length){const al=stack(w);text(al,alerts[0].title,10,COLOR.accent,true);al.url=localLink(p,"detail","detail");w.addSpacer(2);}
  const top=stack(w);text(top,degrees(cur.temp)+(family==="small"?"C":""),family==="small"?30:29,COLOR.primary,true);
  top.addSpacer(4);icon(top,cur.cap,cur.symbol,24);top.addSpacer(5);
  const desc=stack(top,false);text(desc,cur.cap,12,COLOR.primary,true);text(desc,"体感 "+degrees(cur.feels),10,COLOR.muted);
  if(family!=="small"){top.addSpacer();text(top,degrees(day?.low)+" / "+degrees(day?.high),12,COLOR.accent);}
  if(family==="small"){text(w,degrees(day?.low)+" / "+degrees(day?.high),10,COLOR.muted);w.addSpacer(3);text(w,n?(n.summary||"短时降水预报"):futureHours(d)[0]?"下小时降水 "+percent(futureHours(d)[0].pop):"小时预报暂无",11,COLOR.rain);w.addSpacer();return w;}
  w.addSpacer(3);
  if(view==="days"&&family!=="small"){
    text(w,"10日预报 · 降水概率",11,COLOR.rain,true);w.addSpacer(4);if(family==="large")largeDays(w,ds.slice(0,10),today);else compactDays(w,ds.slice(0,4),today);w.url=localLink(p,"detail","days");return w;
  }
  if(view==="detail"){
    const items=[["AQI",displayNumber(cur.aqi)],["湿度",percent(cur.humidity)],["风",cur.wind],["露点",degrees(cur.dew)],["气压",displayNumber(cur.pressure," hPa")],["能见度",displayNumber(cur.vis," km")],["UV",displayNumber(day?.uv)],["月相",day?.moon||"—"]];
    for(let i=0;i<Math.min(items.length,family==="large"?8:4);i+=2){const row=stack(w);text(row,items[i].join("  "),11,COLOR.muted);row.addSpacer();text(row,items[i+1].join("  "),11,COLOR.muted);w.addSpacer(5);}
    if(family==="large"){text(w,"日出 "+(day?.sunrise.slice(11,16)||"—")+"  日落 "+(day?.sunset.slice(11,16)||"—"),12,COLOR.accent);w.addSpacer(8);for(const a of d.life.slice(0,5)){text(w,a.name+"  "+a.status,11,COLOR.muted);w.addSpacer(5);}}
  }else if(view==="rain"||family==="large"){
    const rain=stack(w,false);rain.url=localLink(p,"detail","rain");
    text(rain,n?.summary||"短时降水暂无新数据",11,COLOR.rain,true);
    graph(rain,n?{...n,offset:d.offset}:null,260,family==="large"?38:24);
    const map=stack(w);map.url=d.map||pageURL(p);text(map,d.map?"打开 MSN 降水地图 ›":"打开 MSN 天气 ›",10,COLOR.rain,true);w.addSpacer(3);
    if(family==="large"){hourRow(w,futureHours(d),6);w.addSpacer(5);if(view==="rain"){text(w,"今日预报降雨量 "+displayNumber(day?.rain," mm"),11,COLOR.muted);w.addSpacer(4);text(w,"短时图：相对强度，非概率",10,COLOR.muted);}else largeDays(w,ds.slice(0,5),today);}
  }else{
    const rain=stack(w);rain.url=localLink(p,"detail","rain");text(rain,n?.summary||"短时降水暂无新数据",10,COLOR.rain);rain.addSpacer();const map=stack(rain);map.url=d.map||pageURL(p);text(map,"地图 ›",10,COLOR.rain,true);
    const hr=stack(w,false);hr.url=localLink(p,"detail","days");hourRow(hr,futureHours(d),6);w.addSpacer(3);
    compactDays(w,ds.slice(0,4),today);
  }
  w.addSpacer();return w;
}
function errorWidget(p,e){
  const w=baseWidget(p);text(w,"MSN 天气",16,COLOR.primary,true);w.addSpacer(8);
  const t=w.addText(String(e.message||e).slice(0,100));t.font=Font.systemFont(12);t.textColor=fg(COLOR.accent);t.lineLimit=3;
  w.addSpacer();text(w,e.placeQuery?"点按重选地点":"点按查看 MSN",11,COLOR.rain);
  w.url=e.placeQuery?scriptURL(e.placeQuery):pageURL(p);return w;
}
function escapeHTML(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function safeJSON(v){return JSON.stringify(v).replace(/</g,"\\u003c").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");}
function detailHTML(p,result,initial="overview"){
  const d=result.data,now=Date.now(),today=isoWithLocalOffset(now,d.offset).slice(0,10),day=d.days.find(x=>x.date===today)||d.days[0],n=freshNowcast(d,now),alerts=activeAlerts(d,now);
  const a=activeAlerts(d,now),c=d.current,esc=escapeHTML;
  const daytime=Date.parse(day.sunset)-Date.parse(day.sunrise),mins=Number.isFinite(daytime)&&daytime>=0?Math.round(daytime/60000):null;
  const metrics=[["空气质量",displayNumber(c.aqi)+" "+c.aqiSeverity],["主要污染物",c.pollutant||"—"],["风向风速",c.wind],["阵风",displayNumber(c.gust," km/h")],["湿度",percent(c.humidity)],["露点",degrees(c.dew)],["气压",displayNumber(c.pressure," hPa")],["能见度",displayNumber(c.vis," km")],["云量",percent(c.cloud)],["当前UV",displayNumber(c.uv)],["日UV",displayNumber(day.uv)+" "+day.uvDesc],["日预报降雨量",displayNumber(day.rain," mm")],["日预报降雪量",displayNumber(day.snow," mm")]];
  const data={days:d.days,hours:d.hours,now,offset:d.offset,today,initial,nowcast:n};
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'"><title>MSN 天气</title>
<style>
:root{color-scheme:dark;font:16px -apple-system,BlinkMacSystemFont,sans-serif;background:#0a1721;color:#eef6fc}*{box-sizing:border-box}body{margin:0;padding:20px 15px 42px}header{padding:5px 3px 20px}h1,h2,p{margin:0}h1{font-size:19px}h2{font-size:17px;margin-bottom:13px}small,.muted{color:#a1bacb;font-size:12px}section{background:#142b3b;border-radius:18px;margin-bottom:12px;padding:16px}button,a{color:#9ed8ff}button{background:#203c50;border:0;border-radius:12px;padding:11px 14px;font:inherit}button.active{background:#367dab;color:#fff}a{text-decoration:none}nav,.scroll{display:flex;gap:8px;overflow-x:auto;white-space:nowrap;padding-bottom:8px}.hero{font-size:58px;font-weight:600;letter-spacing:-3px;margin:9px 0}.split{display:flex;align-items:center;justify-content:space-between;gap:8px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}.metric{background:#1d3545;padding:12px;border-radius:12px;overflow-wrap:anywhere}.metric strong{display:block;font-size:16px;margin-top:5px}.alert{border-left:4px solid #e5b667;background:#3b3024}.alert p{margin-top:7px;font-size:13px;line-height:1.5}.day{display:grid;grid-template-columns:58px 1fr 52px 76px;gap:7px;align-items:center;border-top:1px solid #2c4452;padding:12px 0;font-size:13px}.chart{display:flex;align-items:flex-end;gap:3px;height:120px;border-bottom:1px solid #6b8495;padding:2px;overflow-x:auto}.chart button{flex:1;min-width:7px;height:100%;padding:0;background:transparent;border-radius:0;display:flex;align-items:flex-end}.bar{width:100%;background:#77c7f6;min-height:0;border-radius:3px 3px 0 0}.missing{border-bottom:2px dotted #91a6b3}.row{padding:11px 0;border-top:1px solid #2c4452}.row p{font-size:13px;line-height:1.6;margin-top:4px}.foot{font-size:12px;color:#a1bacb;line-height:1.6}select{font:inherit;background:#203c50;color:white;border:0;border-radius:9px;padding:8px}#dayStatus{margin:8px 0}.links{display:flex;gap:10px;flex-wrap:wrap}
</style></head><body>
<header><div class="split"><h1>${esc(p.shortName||d.label)}</h1><button id="refresh">刷新</button></div><small>${esc(p.mode)} · 数据 MSN · ${esc(d.provider)} · ${result.cached?"缓存 ":""}${esc(isoWithLocalOffset(d.observed,d.offset).replace("T"," "))}</small></header>
<section><div class="split"><div><div class="hero">${esc(degrees(c.temp))}C</div><b>${esc(c.cap)}</b></div><div>体感 ${esc(degrees(c.feels))}<p class="muted">最高 ${esc(degrees(day.high))} · 最低 ${esc(degrees(day.low))}</p></div></div></section>
${a.map(x=>`<section class="alert"><h2>${esc(x.title)}</h2><small>${esc(x.credit)} · ${esc(isoWithLocalOffset(x.start,d.offset).replace("T"," "))} — ${esc(isoWithLocalOffset(x.end,d.offset).replace("T"," "))}</small><p>${esc(x.guide)}</p></section>`).join("")}
<section id="rain"><h2>短时降水</h2><p>${esc(n?.summary||"MSN 暂无有效短时数据")}</p><div id="nowChart" class="chart"></div><div class="split muted" id="nowAxis"></div><p id="nowValue" class="muted">相对强度 · 非降雨概率</p><div class="links"><button id="map">${d.map?"MSN 降水地图":"MSN 天气（地图暂缺）"}</button><button id="official">MSN 天气</button></div></section>
<section id="hourly"><h2>逐小时预报</h2><div class="scroll" id="dates"></div><div class="split"><select id="metric"><option value="temp">温度 °C</option><option value="pop">降雨概率 %</option><option value="rain">降雨量 mm</option><option value="snow">降雪量 mm</option><option value="feels">体感 °C</option><option value="wind">风速 km/h</option><option value="humidity">湿度 %</option><option value="uv">紫外线</option><option value="pressure">气压 hPa</option><option value="cloud">云量 %</option></select><small id="dayStatus"></small></div><div id="hourChart" class="chart"></div><div class="split muted" id="hourAxis"></div><div id="hourValue" class="muted">点按柱图查看数值</div><div id="hourList" class="scroll"></div><p id="summary" class="foot"></p><button id="officialDay">打开官方日详情</button></section>
<section id="days"><h2>10日天气</h2>${d.days.filter(x=>x.date>=today).map(x=>`<div class="day" data-date="${esc(x.date)}"><b>${esc(dayLabel(x.date,today))}</b><span>${esc(x.cap)}</span><span>${esc(percent(x.pop))}</span><span>${esc(degrees(x.low)+" / "+degrees(x.high))}</span></div>`).join("")}</section>
<section id="detail"><h2>今日指标</h2><div class="grid">${metrics.map(x=>`<div class="metric"><small>${esc(x[0])}</small><strong>${esc(x[1])}</strong></div>`).join("")}</div><p class="foot">AQI等级采用 MSN 原始标准；无完整污染物浓度时不补造。</p></section>
<section><h2>日照与月相</h2><div class="grid"><div class="metric">日出<strong>${esc(day.sunrise.slice(11,16)||"—")}</strong></div><div class="metric">日落<strong>${esc(day.sunset.slice(11,16)||"—")}</strong></div><div class="metric">白昼<strong>${mins===null?"—":Math.floor(mins/60)+"小时"+mins%60+"分钟"}</strong></div><div class="metric">月相<strong>${esc(day.moon||"—")}</strong></div></div></section>
<section><h2>健康与活动</h2>${d.life.length?d.life.map(x=>`<div class="row"><div class="split"><b>${esc(x.name)}</b><span>${esc(x.status)}</span></div><p>${esc(x.summary)}</p></div>`).join(""):"MSN 未返回生活指数"}</section>
<p class="foot" id="alertStatus">${a.length?"预警来源 MSN；请以官方预警为准。":"MSN 本次未提供可确认的有效预警，不代表没有预警。"}<br>数据源：MSN；OSM 仅用于地名解析。<br>短时预报时间有限，iOS 桌面非实时更新。</p><button id="cache">缓存管理</button>
<script>
const data=${safeJSON(data)};
let selected=data.today,rows=data.hours.filter(h=>h.date===selected&&h.ts>=data.now-3600000),queue=[],waiter=null;
const el=id=>document.getElementById(id);
function send(x){if(waiter){const f=waiter;waiter=null;f(x)}else queue.push(x)}
window.take=function(f){if(queue.length)f(queue.shift());else waiter=f}
function dom(tag,txt){const x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;return x}
function plot(target,values,labels,valEl,unit){const root=el(target);root.replaceChildren();const known=values.filter(v=>typeof v==="number"&&Number.isFinite(v)),min=Math.min(0,...known),max=Math.max(0,...known),span=max-min||1;values.forEach((v,i)=>{const b=dom("button"),bar=dom("span");bar.className="bar"+(v==null?" missing":"");b.style.position="relative";bar.style.position="absolute";bar.style.left="0";bar.style.bottom=(v==null?0:(Math.min(0,v)-min)/span*100)+"%";bar.style.height=v==null?"3px":Math.max(v===0?1:2,Math.abs(v)/span*100)+"%";b.setAttribute("aria-label",labels[i]+" "+(v==null?"缺失":v+unit));b.onclick=()=>el(valEl).textContent=labels[i]+" · "+(v==null?"—":v+unit);b.append(bar);root.append(b)});}
function local(t){return new Date(t+data.offset*60000).toISOString().slice(11,16)}
function renderHours(){const k=el("metric").value,unit=({temp:"°C",feels:"°C",pop:"%",rain:" mm",snow:" mm",humidity:"%",wind:" km/h",pressure:" hPa",uv:"",cloud:"%"})[k];plot("hourChart",rows.map(h=>h[k]),rows.map(h=>h.local), "hourValue",unit);el("hourAxis").replaceChildren(dom("span",rows[0]?.local||"—"),dom("span",rows.at(-1)?.local||"—"));el("hourList").replaceChildren(...rows.map(h=>{const b=dom("button",h.local+" "+(h[k]??"—")+(h[k]==null?"":unit));b.onclick=()=>el("hourValue").textContent=h.local+" "+h.cap+" · "+(h[k]??"—")+(h[k]==null?"":unit);return b}));const d=data.days.find(x=>x.date===selected);el("summary").textContent=(d?.dayText||"")+" "+(d?.nightText||"");}
function choose(date){selected=date;rows=data.hours.filter(h=>h.date===date&&(date!==data.today||h.ts>=data.now-3600000));document.querySelectorAll("#dates button").forEach(b=>b.classList.toggle("active",b.dataset.date===date));el("dayStatus").textContent=rows.length>=23||date===data.today?"":"加载中…";renderHours();if(date!==data.today&&rows.length<23)send({type:"day",date});}
window.receive=function(r){if(r.date!==selected)return;el("dayStatus").textContent=r.error?"加载失败，点日期重试 / 官方详情":r.stale?"旧缓存":(r.hours.length+"小时");if(!r.error){rows=r.hours;renderHours();}}
for(const d of data.days.filter(x=>x.date>=data.today)){const b=dom("button",d.date.slice(5));b.dataset.date=d.date;b.onclick=()=>choose(d.date);el("dates").append(b)}
document.querySelectorAll(".day").forEach(x=>x.onclick=()=>{choose(x.dataset.date);el("hourly").scrollIntoView({behavior:"smooth"})});
el("metric").onchange=renderHours;choose(data.today);
if(data.nowcast){const n=data.nowcast,ls=n.rates.map((_,i)=>local(n.ts+i*n.step*60000));plot("nowChart",n.rates,ls,"nowValue","（源相对速率值）");el("nowAxis").replaceChildren(dom("span",ls[0]),dom("span",ls.at(-1)))}
else el("nowChart").style.display="none";
for(const id of ["refresh","map","official","cache"])el(id).onclick=()=>send({type:id});
el("officialDay").onclick=()=>send({type:"officialDay",date:selected});
if(data.initial==="rain")el("rain").scrollIntoView();if(data.initial==="days")el("hourly").scrollIntoView();if(data.initial==="detail")el("detail").scrollIntoView();
</script></body></html>`;
}
async function showDetail(p,result,view){
  const w=new WebView();await w.loadHTML(detailHTML(p,result,view));
  let closed=false;const presented=w.present(true).then(()=>{closed=true;return null;});
  try{
    while(!closed){
      const message=await Promise.race([presented,w.evaluateJavaScript("window.take(completion)",true)]);
      if(closed||!message)break;
      const day=result.data.days.find(x=>x.date===message.date);
      if(message.type==="day"&&day){
        let reply;try{reply=await dayHours(p,day);}catch(e){reply={date:day.date,error:true};}
        if(!closed)await w.evaluateJavaScript("window.receive("+safeJSON(reply)+")");
      }else if(message.type==="map"){Safari.open(result.data.map||pageURL(p));}
      else if(message.type==="official"){Safari.open(pageURL(p));}
      else if(message.type==="officialDay"&&day){Safari.open(day.link||pageURL(p));}
      else if(message.type==="refresh"){
        try{result=await weather(p,true);if(!closed)await w.loadHTML(detailHTML(p,result,view));}catch(e){const a=new Alert();a.title="刷新失败";a.message=String(e);a.addAction("好");await a.presentAlert();}
      }else if(message.type==="cache"){
        const a=new Alert();a.title="V3.0 缓存";a.message=(cacheEntries().reduce((s,x)=>s+x.kb,0)/1000).toFixed(2)+" MB / "+SETTINGS.cacheMB+" MB";a.addDestructiveAction("清除 V3 缓存");a.addCancelAction("保留");if(await a.presentSheet()===0)for(const x of cacheEntries())FM.remove(x.path);
      }
    }
  }catch(e){console.log("详情交互异常："+e);if(!closed){const a=new Alert();a.title="详情交互暂不可用";a.addAction("打开 MSN");a.addCancelAction("关闭");if(await a.presentAlert()===0)Safari.open(pageURL(p));}}
  await presented;
}
async function main(){
  let p={lat:SETTINGS.defaultLat,lon:SETTINGS.defaultLon,mode:"默认"},w;
  const family=config.widgetFamily||SETTINGS.previewSize,view=options().view;
  try{
    prune();p=await chooseLocation();
    const result=await weather(p);w=render(p,result, family,view);
    Script.setWidget(w);
    if(config.runsInApp&&!config.runsInWidget){
      if(args.queryParameters?.action==="detail"){await showDetail(p,result,view);}
      else{
        const a=new Alert();a.title="MSN Weather V3.0";a.message=result.data.label;a.addAction("完整天气详情");a.addAction("预览小号");a.addAction("预览中号");a.addAction("预览大号");a.addCancelAction("完成");
        const i=await a.presentSheet();if(i===0)await showDetail(p,result,view);if(i===1)await render(p,result,"small",view).presentSmall();if(i===2)await render(p,result,"medium",view).presentMedium();if(i===3)await render(p,result,"large",view).presentLarge();
      }
    }
  }catch(e){
    console.log(String(e));w=errorWidget(p,e);Script.setWidget(w);if(config.runsInApp&&!config.runsInWidget){const a=new Alert();a.title="天气暂不可用";a.message=String(e);a.addAction("打开 MSN");a.addCancelAction("关闭");if(await a.presentAlert()===0)Safari.open(pageURL(p));}
  }
  Script.complete();
}
await main();
