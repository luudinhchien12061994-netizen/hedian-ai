import type { Preset, TravelMode } from "@hedian/contracts";
import {point} from "@hedian/spatial-core";

// [station, lon, lat, mode, district, demo persona]. Personas only name the public-station anchors.
type Station=[string,number,number,TravelMode,string,string,("elder"|"child"|"mobility")?];
function preset(presetId:string,city:string,cityAdcode:string,title:string,stations:Station[]):Preset&{personas:string[]} {
  return {presetId,city,cityAdcode,title,mode:presetId==="shenzhen"?"hexie":"heju",description:`公开站点示范模板 · ${stations.map(s=>s[0]).join(" / ")}`,anchorCount:stations.length,
    anchors:stations.map(([label,lon,lat,travelMode,district,,care])=>({label,coord:point(lon,lat),travelMode,city,district,adcode:cityAdcode,...(care?{care}:{})})),
    personas:stations.map(s=>s[5])};
}
const additional=[
  preset("beijing-family","北京市","110000","北京 · 周末家宴（关怀出行）",[["国贸站",116.461841,39.909104,"transit","朝阳区","兰姨","elder"],["望京站",116.4697,39.9986,"transit","朝阳区","予安","child"],["六里桥站",116.302808,39.880239,"driving","丰台区","明远"],["北京南站",116.379008,39.865012,"driving","丰台区","秋禾"]]),
  preset("beijing-team","北京市","110000","北京 · 8 人团队团建",[["西二旗站",116.3063,40.053,"driving","海淀区","承宇"],["望京站",116.4697,39.9986,"transit","朝阳区","沐晴"],["国贸站",116.461841,39.909104,"transit","朝阳区","知行"],["中关村站",116.3165,39.9839,"bicycling","海淀区","书宁"],["六里桥站",116.302808,39.880239,"driving","丰台区","子昂"],["宋家庄站",116.428368,39.845849,"transit","丰台区","林溪"],["西直门站",116.355426,39.940474,"bicycling","西城区","星野"],["北京南站",116.379008,39.865012,"driving","丰台区","若川"]]),
];
export const presets=[
  preset("beijing","北京市","110000","北京 · 四方来聚",[["望京站",116.4697,39.9986,"transit","朝阳区","小林"],["西二旗站",116.3063,40.053,"driving","海淀区","老周"],["国贸站",116.4618,39.9085,"transit","朝阳区","阿哲"],["中关村站",116.3165,39.9839,"bicycling","海淀区","小雨"]]),
  preset("shanghai","上海市","310000","上海 · 跨江看展",[["张江高科站",121.5873,31.2018,"transit","浦东新区","小陈"],["徐家汇站",121.4374,31.1951,"driving","徐汇区","老王"],["五角场站",121.5146,31.2981,"transit","杨浦区","阿宁"]]),
  preset("hangzhou","杭州市","330100","杭州 · 周末湖畔",[["良睦路站",119.9988,30.2803,"transit","余杭区","小舟"],["江陵路站",120.2106,30.2088,"driving","滨江区","老许"],["黄龙体育中心站",120.1268,30.2692,"bicycling","西湖区","阿乐"]]),
  preset("chengdu","成都市","510100","成都 · 午后茶局",[["天府三街站",104.0699,30.5461,"transit","武侯区","小唐"],["高升桥站",104.0401,30.6362,"bicycling","武侯区","阿杰"],["建设北路站",104.0993,30.6695,"transit","成华区","小雅"]]),
  preset("shenzhen","深圳市","440300","深圳 · 双人通勤",[["深大站",113.9506,22.5409,"transit","南山区","阿峰"],["市民中心站",114.0614,22.5425,"transit","福田区","小雯"]]),
  ...additional
];
