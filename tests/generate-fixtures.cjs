// Independently constructed synthetic data for offline testing. No captured provider responses.
const fs=require('node:fs');
const loc={latitude:39.9042,longitude:116.4074,locality:'北京',region:'北京市',displayName:'北京市'};
const time='2026-12-18T11:53:00+08:00';
const date=i=>new Date(Date.UTC(2026,11,18+i)).toISOString().slice(0,10);
const ts=(i,h)=>date(i)+'T'+String(h).padStart(2,'0')+':00:00+08:00';
const hour=(i,h)=>({timeStr:ts(i,h),temperature:6,cap:'小雨',symbol:'d420',precipitation:40,rainAmount:0.2});
const days=Array.from({length:10},(_,i)=>({almanac:{valid:date(i),sunrise:ts(i,7),sunset:ts(i,17)},highTemp:7,lowTemp:2,cap:'小雨',symbol:'d420',precipitation:40,rainAmount:2,deepLink:'https://www.msn.com/zh-cn/weather/forecast/in-example?loc=example&day='+(i+1),hourly:[]}));
const state=(location=loc,selected=null)=>{
 const forecast=structuredClone(days);
 if(selected===null){forecast[0].hourly=Array.from({length:13},(_,i)=>hour(0,i+11));forecast[1].hourly=Array.from({length:12},(_,i)=>hour(1,i));}
 else forecast[selected].hourly=Array.from({length:selected===0?13:24},(_,i)=>hour(selected,selected===0?i+11:i));
 return {currentLocation:location,currentCondition:{currentRaw:{temp:6,cap:'小雨',symbol:'d420',created:time},unitsRaw:{temperature:'°C',height:'mm',speed:'km/h'}},lastUpdated:time,forecast,provider:{name:'Synthetic test'},nowcasting:{timestamp:time,minutesBetweenHorrizons:5,precipitationRate:Array(49).fill(0)},alertsInfoList:[{title:'暴雪 - 蓝色预警',severity:'blue',start:'2026-12-18T10:00:00+08:00',end:'2026-12-18T13:00:00+08:00'}],pastData:{todayPastHours:[{timeStr:ts(0,9),temperature:5,cap:'雨',precipitationHeightUnit:'mm'},{timeStr:ts(0,10),temperature:6,cap:'雨',precipitationHeightUnit:'mm'}]}};
};
function html(r){return '<script id="redux-data">'+JSON.stringify({WeatherData:{'_@STATE@_':r}})+'</script><a href="https://www.msn.com/zh-cn/weather/maps/precipitation">map</a>';}
for(const dir of ['v3-probes','mobile-research'])fs.mkdirSync(dir,{recursive:true});
fs.writeFileSync('v3-probes/live.html',html(state()));
for(let i=0;i<10;i++)fs.writeFileSync('v3-probes/day'+(i+1)+'.html',html(state(loc,i)));
for(const [name,location] of [['examplecity',loc],['shanghai',{latitude:31.23,longitude:121.47}],['beijing',loc],['tokyo',{latitude:35.68,longitude:139.69}]])fs.writeFileSync('mobile-research/'+name+'_mobile.html',html(state(location)));
for(const q of ['示例镇','同名镇'])fs.writeFileSync('msn_'+q+'.data',html({currentLocation:loc}));
const town=(name,lat,lon,suffix)=>({lat:String(lat),lon:String(lon),name,display_name:name+', '+suffix,category:'place'});
fs.writeFileSync('osm_示例镇.data',JSON.stringify([town('示例镇',39.95,116.50,'虚构市')]));
fs.writeFileSync('osm_同名镇.data',JSON.stringify([town('同名镇',30,110,'虚构甲市'),town('同名镇',40,120,'虚构乙市')]));
