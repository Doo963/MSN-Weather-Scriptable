// Public source snapshot: privacy-safe city example; public Nominatim disabled.
// MSN 天气 V2.0 · Scriptable 中文小组件
// 2026-12-18：采用 MSN 公共天气网页内嵌的 JSON，不使用第三方天气 API。
// Parameter 支持城市/区县/乡镇/街道名、英文、auto、fixed 或 纬度,经度。
const SETTINGS = {
  autoLocation: true,
  defaultLat: 39.9042,
  defaultLon: 116.4074,
  defaultName: "北京市",
  refreshMinutes: 30,
  cacheHours: 12,
  previewSize: "medium" // small / medium / large
};

const PAGE = "https://www.msn.com/zh-cn/weather";
const FM = FileManager.local();
const DIR = FM.joinPath(FM.documentsDirectory(), "MSNWeatherCache");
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
const PLACE_DIR=FM.joinPath(FM.documentsDirectory(),"MSNWeatherPlacesV2");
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
function placeCacheFile(q) { return FM.joinPath(PLACE_DIR,keyName(q.toLowerCase())+".json"); }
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
    FM.writeString(placeCacheFile(q),JSON.stringify({...d,query:q.toLowerCase(),updatedAt:Date.now()}));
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
  if(!manual&&cached) {
    if(validPlace(cached.selected))return {...cached.selected,mode:"地名",query:q};
    throw locationError(q,cached.error||"地点重名，点击组件选择");
  }
  let options=[],osmFailed=false;
  // 已有候选时直接重选，无需再次请求；仅在未找到或服务失败时由用户主动重查。
  if(manual&&cached&&Array.isArray(cached.candidates)&&cached.candidates.length&&!cached.osmFailed) {
    options=cached.candidates.filter(validPlace);
  } else {
    const [msn,osm]=await Promise.all([
      getMSNPlace(q).catch(e=>{console.log("MSN 地名查询："+e);return null;}),
      getOSMPlaces(q).catch(e=>{osmFailed=true;console.log("OSM 地名查询："+e);return [];})
    ]);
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
  a.title="MSN 天气 V2.0";
  a.message="输入城市、区县、乡镇、街道、英文地名或纬度,经度。\n留空 = 自动定位；fixed = 北京。";
  a.addTextField("例如 北京市朝阳区","");
  a.addAction("搜索 / 预览");
  a.addCancelAction("取消");
  const i=await a.presentAlert();
  return i<0?"":cleanQuery(a.textFieldValue(0));
}
async function chooseLocation() {
  const home={lat:SETTINGS.defaultLat,lon:SETTINGS.defaultLon,label:SETTINGS.defaultName,mode:"默认"};
  const qp=args.queryParameters||{};
  let param=cleanQuery(args.widgetParameter||qp.place||"");
  const manual=!!config.runsInApp&&!config.runsInWidget;
  if(manual&&!param)param=await manualInput();
  const token=param.toLowerCase();
  if(token==="fixed"||token==="默认"||!SETTINGS.autoLocation&&!param)return {...home,mode:"固定"};
  if(param&&!["auto","自动","自动定位","gps"].includes(token)) {
    const m=param.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if(m) {
      if(!coordsValid(Number(m[1]),Number(m[2])))throw new Error("经纬度超出范围");
      return {lat:Number(m[1]),lon:Number(m[2]),label:"指定位置",mode:"固定"};
    }
    return await resolvePlace(param,manual||qp.choose==="1");
  }
  try {
    Location.setAccuracyToKilometer();
    const loc=config.runsInWidget?await timeout(Location.current(),8000):await Location.current();
    if(!coordsValid(loc.latitude,loc.longitude))throw new Error("定位无效");
    return {lat:loc.latitude,lon:loc.longitude,label:SETTINGS.defaultName,mode:"定位"};
  }catch(e){console.log("定位失败，使用北京："+e);return home;}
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

// 解析服务器渲染的公开页面，不执行其 JavaScript。
function parseMSN(html, p, fetchedAt = Date.now()) {
  const m = html.match(/<script\b(?=[^>]*\bid=["']redux-data["'])[^>]*>([\s\S]*?)<\/script\s*>/i);
  if (!m) throw new Error("MSN 页面未返回预报 JSON");
  const state = JSON.parse(m[1]);
  const raw = state.WeatherData && state.WeatherData["_@STATE@_"];
  if (!raw || !raw.currentCondition || !Array.isArray(raw.forecast)) throw new Error("MSN 数据结构已变化");
  const cur = raw.currentCondition;
  const c = cur.currentRaw || {};
  const units = cur.unitsRaw || {};
  if (!/°?C|Celsius|摄氏/i.test(String(cur.degreeSetting || units.temperature || ""))) {
    throw new Error("MSN 未返回摄氏数据");
  }
  const l = raw.currentLocation || {};
  const actual = {lat:numeric(l.latitude),lon:numeric(l.longitude)};
  if (!coordsValid(actual.lat,actual.lon) || distance(p,actual)>5) throw new Error("MSN 返回位置与请求坐标不符");
  const offset = findOffset(raw);
  const locDate = isoWithLocalOffset(fetchedAt,offset).slice(0,10);
  const hours = [], days = [];
  const seen = new Set();
  for (const day of raw.forecast) {
    const date = (day.almanac && day.almanac.valid || "").slice(0,10) ||
      isoWithLocalOffset(dateValue(day.day || day.validTime), offset).slice(0,10);
    const high = numeric(day.highTemp), low = numeric(day.lowTemp);
    if (date && high !== null && low !== null) days.push({
      date, high, low, cap:day.cap || day.dayCap || "", symbol:day.symbol || day.daySymbol || "",
      pop:probability(day.precipitation)
    });
    for (const h of Array.isArray(day.hourly) ? day.hourly : []) {
      const time = dateValue(h.time) || h.timeStr;
      const ts = Date.parse(time);
      const temp = numeric(h.temperature);
      if (!Number.isFinite(ts) || temp === null || seen.has(ts)) continue;
      seen.add(ts);
      hours.push({ts, local: (h.timeStr || "").slice(11,16) || isoWithLocalOffset(ts,offset).slice(11,16),
        temp, cap:h.cap || "", symbol:h.symbol || "", pop:probability(h.precipitation)});
    }
  }
  hours.sort((a,b)=>a.ts-b.ts);
  days.sort((a,b)=>a.date.localeCompare(b.date));
  const currentTemp = numeric(c.temp ?? cur.currentTemperature);
  if (currentTemp === null || days.length === 0 || hours.length === 0) throw new Error("MSN 缺少必要预报字段");
  const observed = Date.parse(c.created || raw.lastUpdated);
  if (!Number.isFinite(observed) || Math.abs(fetchedAt-observed)>24*3600000) throw new Error("MSN 当前天气时间异常");
  const currentDay = days.find(d=>d.date===locDate);
  if (!currentDay) throw new Error("MSN 今日预报缺失");
  const city = l.subRegion || l.region || "";
  const district = l.locality || "";
  const label = [city,district].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join("·") || l.displayName || "当前位置";
  return {version:1, fetchedAt, observed, offset, lat:p.lat, lon:p.lon, label,
    provider:raw.provider && raw.provider.name || "",
    current:{temp:currentTemp,feels:numeric(c.feels ?? cur.feels),cap:c.cap || cur.shortCap || "天气",
      symbol:c.symbol || cur.symbol || "", humidity:numeric(c.rh ?? cur.humidity),
      wind:cur.windDesc || "", aqi:numeric(c.aqi ?? cur.aqi)},
    hours,days};
}

function cacheFile(p) {
  // 缓存按约 1km 经纬网格区分，避免不同城市数据混淆。
  return FM.joinPath(DIR, p.query ? "v2-name-"+keyName(p.query.toLowerCase())+"-"+p.lat.toFixed(4)+"_"+p.lon.toFixed(4)+".json" : "v1-" + p.lat.toFixed(2) + "_" + p.lon.toFixed(2) + ".json");
}
function readCache(p) {
  try {
    const path = cacheFile(p);
    if (!FM.fileExists(path)) return null;
    const d = JSON.parse(FM.readString(path));
    if (d.version!==1 || !d.current || !Array.isArray(d.days) || !Array.isArray(d.hours) ||
        !coordsValid(d.lat,d.lon) || distance(p,d)>2 || Date.now()-d.fetchedAt>SETTINGS.cacheHours*3600000 ||
        d.fetchedAt > Date.now()+60000) return null;
    return d;
  } catch(e) { return null; }
}
function saveCache(p,d) {
  try {
    if (!FM.fileExists(DIR)) FM.createDirectory(DIR,true);
    FM.writeString(cacheFile(p), JSON.stringify(d));
  } catch(e) { console.log("缓存写入失败：" + e); }
}
async function weather(p) {
  try {
    const req = new Request(pageURL(p));
    req.headers = {"User-Agent":UA, "Accept-Language":"zh-CN,zh;q=0.9",
      "Accept":"text/html,application/xhtml+xml"};
    req.timeoutInterval = 15;
    const html = await req.loadString();
    if (!req.response || req.response.statusCode!==200) throw new Error("HTTP " + (req.response && req.response.statusCode));
    const data = parseMSN(html,p);
    saveCache(p,data);
    return {data, cached:false};
  } catch(e) {
    console.log("MSN 请求失败：" + e);
    const cached = readCache(p);
    if (cached) return {data:cached,cached:true};
    throw e;
  }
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
function render(p,result,family) {
  const {data:d,cached}=result, cur=d.current, w=baseWidget(p);
  const today=isoWithLocalOffset(Date.now(),d.offset).slice(0,10);
  const ds=d.days.filter(x=>x.date>=today);
  const nowDay=ds.find(x=>x.date===today);
  const heading=stack(w);
  const short=p.shortName||p.query||"";
  const display=p.query&&short&&!d.label.includes(short)?short+" · "+d.label.split("·").slice(-1)[0]:d.label;
  text(heading,display,12,COLOR.primary,true);heading.addSpacer();
  const stamp=isoWithLocalOffset(d.observed,d.offset).slice(11,16);
  text(heading,(cached?"缓存":p.mode==="默认"?"MSN·默认":"MSN")+(p.geoSource==="OSM"?"·©OSM":"")+" "+stamp,9,cached?COLOR.accent:COLOR.muted);
  w.addSpacer(3);
  const main=stack(w);
  text(main,degrees(cur.temp),family==="small"?33:30,COLOR.primary,true);main.addSpacer(6);
  icon(main,cur.cap,cur.symbol,25);
  main.addSpacer(5);
  const detail=stack(main,false);
  text(detail,cur.cap,13,COLOR.primary,true);
  text(detail,"体感 "+degrees(cur.feels),10,COLOR.muted);
  if(family!=="small") {
    main.addSpacer();
    const hl=stack(main,false);
    text(hl,"最高 "+degrees(nowDay?.high),11,COLOR.accent);
    text(hl,"最低 "+degrees(nowDay?.low),11,COLOR.muted);
  }
  w.addSpacer(3);
  const hs=futureHours(d);
  if(family==="small") {
    if(nowDay) text(w,"低 "+degrees(nowDay.low)+"  高 "+degrees(nowDay.high),11,COLOR.muted);
    w.addSpacer(4);
    const h=hs[0];
    text(w,h?h.local+" 降水 "+percent(h.pop):"暂无逐时预报",11,COLOR.rain,true);
  } else {
    hourRow(w,hs,6);
    w.addSpacer(3);
    if(family==="large") {
      const meta=stack(w);
      text(meta,"湿度 "+percent(cur.humidity),11,COLOR.muted);meta.addSpacer();
      text(meta,cur.wind||"风力 —",11,COLOR.muted);meta.addSpacer();
      text(meta,"AQI "+(cur.aqi??"—"),11,COLOR.muted);
      w.addSpacer(8);
      text(w,"未来天气",12,COLOR.accent,true);w.addSpacer(6);
      largeDays(w,ds.slice(0,7),today);
    } else {
      compactDays(w,ds.slice(0,4),today);
    }
  }
  w.addSpacer();
  if(family==="large") {
    const footer=stack(w);
    text(footer,cached?"缓存 · 非实时":"数据来源 MSN",9,cached?COLOR.accent:COLOR.muted);
    footer.addSpacer();text(footer,p.geoSource==="OSM"?"定位 © OpenStreetMap":d.provider||"天气",9,COLOR.muted);
  }
  if(cached) w.refreshAfterDate=new Date(Date.now()+15*60000);
  return w;
}
function errorWidget(p,e) {
  const w=baseWidget(p);
  text(w,"MSN 天气",15,COLOR.primary,true);
  w.addSpacer(9);text(w,"暂时无法更新",16,COLOR.accent,true);w.addSpacer(5);
  const t=w.addText(String(e.message||e).slice(0,100));
  t.font=Font.systemFont(11);t.textColor=fg(COLOR.muted);t.lineLimit=3;
  w.addSpacer();text(w,e.placeQuery?"点击选择/重试地点":"点击打开 MSN 网页",11,COLOR.rain);
  if(e.placeQuery)w.url=scriptURL(e.placeQuery);
  w.refreshAfterDate=new Date(Date.now()+(e.placeQuery?60:15)*60000);
  return w;
}
async function main() {
  let p={lat:SETTINGS.defaultLat,lon:SETTINGS.defaultLon,mode:"默认"};
  let w;
  const family=config.widgetFamily||SETTINGS.previewSize;
  try {
    p=await chooseLocation();
    const result=await weather(p);
    console.log("MSN "+result.data.label+" | "+result.data.provider+" | "+result.data.hours.length+" 小时数据 | "+result.data.days.length+" 日数据 | "+(result.cached?"缓存":"联网"));
    w=render(p,result,family);
  } catch(e) { console.log(String(e));w=errorWidget(p,e); }
  Script.setWidget(w);
  if(config.runsInApp) {
    if(family==="small") await w.presentSmall();
    else if(family==="large") await w.presentLarge();
    else await w.presentMedium();
  }
  Script.complete();
}
await main();
