---
name: hedian-local
description: 在本地用合点 AI 找多人公平见面点：按每个人的交通方式和可接受时间，经高德真实路线核验候选并排序；也可解析同城组局草稿，或比较已有路线分钟数。适用于聚会选址、通勤片区比较和地图服务返回值复核。
---

从项目根目录使用 `node apps/api/src/mcp.ts` 启动 stdio 服务。客户端若从其他目录启动，请将脚本参数换成绝对路径。运行前安装锁文件依赖，使用 Node 24。

| 工具 | 作用 | 调用参数示例 |
| --- | --- | --- |
| `find_fair_meeting_point` | 用公开站点示范组局创建房间，经高德路线真实核验后返回公平候选、逐人分钟、最远者和快慢差距；也支持自选城市和个人绕行上限 | `{"presetId":"shenzhen","dateTime":"2026-12-09T08:30:00+08:00"}` |
| `draft_meetup` | 把一句话解析成可编辑的同城组局草稿（北京时间） | `{"text":"武汉市，2026-12-12 15:00，小林从光谷广场坐地铁，小周从江汉路开车"}` |
| `compare_routes` | 只按调用方提供的逐人路线和预算比较候选，不发起任何地图请求 | `{"members":[{"mode":"transit","maxMinutes":50},{"mode":"walking","maxMinutes":30}],"places":[{"name":"已核验的会合点","legs":[{"minutes":35,"transfers":1,"walkingMinutes":6},{"minutes":22,"transfers":0,"walkingMinutes":22}]}]}` |

`find_fair_meeting_point` 需要本机合点服务正在运行（`pnpm start` 或 `node --env-file-if-exists=.env apps/api/src/server.ts`），端口读取 `PORT`，默认 3001。`presetId` 可选 `beijing`、`shanghai`、`hangzhou`、`chengdu`、`shenzhen`；省略 `dateTime` 时取下一个合理时段（合聚为下一个 18:30，合栖为下一个工作日 08:30）。每次调用都会新建一个使用公开站点的房间并提交真实计算，与网页共享 API 缓存、限速和配额。
`find_fair_meeting_point` 也可以使用 `custom`：

```json
{"custom":{"city":"成都市","originalName":"尚东茶楼","members":[{"station":"龙泉驿站","mode":"transit","maxMinutes":79,"maxExtraMinutes":12},{"station":"犀浦站","mode":"driving","maxMinutes":79,"maxExtraMinutes":12},{"station":"春熙路站","mode":"bicycling","maxMinutes":62,"maxExtraMinutes":12}]}}
```

`custom` 需要 2 至 12 个公共站点。指定 `maxExtraMinutes` 时必须提供 `originalName`，且原店全名在指定城市唯一匹配；无法唯一匹配时工具拒绝继续。返回结果明确标注公共站点试算不代表本人同意，实际房间仍须由独立成员接手并表态。

将草稿中缺失的城市、北京时间、成员和地点交给使用者校对。`compare_routes` 只使用来方提供的路线证据，保留每个候选相同的成员顺序。超过任何一人的时间预算会排除该候选。缺少路线时先补查，不能以直线距离代填。

成员自行建房、投票或生成官方专属地图时，回到网页的房间会话。此 stdio 服务不读取原始地址库、邀请凭据或千舆密钥。运行 `node --test apps/api/test/mcp.test.ts` 可通过 SDK 客户端核对握手、工具清单、正常及异常响应，以及 stdio → HTTP → 引擎的集成路径。
