import type {EvaluationGroup,TravelMode} from '@hedian/contracts';

// First eight station POIs (typecode 150500) from Amap v3/place/text per city, 2026-12-08 CST.
const cities=[
  ['beijing','北京市','110000','国贸 116.461841 39.909104|草桥 116.351387 39.845869|十里河 116.458103 39.866135|宋家庄 116.428368 39.845849|天宫院 116.319932 39.670342|六里桥 116.302808 39.880239|西直门 116.355426 39.940474|北京南站 116.379008 39.865012'],
  ['shanghai','上海市','310000','虹桥火车站 121.318910 31.193987|南京东路 121.484628 31.238101|陆家嘴 121.502129 31.238259|徐家汇 121.436603 31.195514|人民广场 121.475108 31.232687|龙阳路 121.557634 31.203575|九亭 121.319423 31.137252|上海火车站 121.457939 31.249632'],
  ['hangzhou','杭州市','330100','龙翔桥 120.164052 30.254642|凤起路 120.162887 30.263779|吴山广场 120.163854 30.239850|湘湖 120.234391 30.167585|城站 120.180768 30.244717|火车东站 120.213229 30.291459|定安路 120.167751 30.245954|文海南路 120.375052 30.310983'],
  ['chengdu','成都市','510100','犀浦 103.969815 30.757706|春熙路 104.080019 30.653389|驷马桥 104.093329 30.695502|火车南站 104.067393 30.605459|成都东客站 104.140357 30.629330|理工大学 104.137900 30.673375|海昌路 104.071583 30.492778|龙泉驿 104.267966 30.560111'],
  ['shenzhen','深圳市','440300','福田口岸 114.067731 22.515176|岗厦北 114.067964 22.538320|华强北 114.085413 22.544441|车公庙 114.025830 22.536247|布吉 114.121159 22.602330|水贝 114.124974 22.573988|大运 114.228163 22.685720|固戍 113.846792 22.601363']
];
export const seed=20261208;
export const adcodes=Object.fromEntries(cities.map(([,city,code])=>[city,code]));
export function sample():EvaluationGroup[]{
  let state=seed;
  const draw=(n:number)=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor(state/2**32*n);};
  return cities.flatMap(([key,city,,list])=>Array.from({length:3},(_,i)=>{
    const stations=list.split('|'),length=3+draw(2),modes:TravelMode[]=['transit','driving','bicycling'];
    if(length===4)modes.push(modes[draw(3)]);
    const members=Array.from({length},()=>{
      const [station,lon,lat]=stations.splice(draw(stations.length),1)[0].split(' ');
      return {station,coord:{lon:Number(lon),lat:Number(lat),crs:'GCJ-02' as const},travelMode:modes.splice(draw(modes.length),1)[0],maxMinutes:60+draw(41)};
    });
    return {id:`${key}-${i+1}`,city,members,status:'pending',reason:'尚未执行',top1:null,minTotal:null,midpoint:null,observedAt:null,checked:0,feasible:0,calls:{}};
  }));
}
export function nextSlot(now=new Date()){
  const day=new Date(now.getTime()+8*3600000);
  do{day.setUTCDate(day.getUTCDate()+1);}while([0,6].includes(day.getUTCDay()));
  return day.toISOString().slice(0,10)+'T18:30:00+08:00';
}
