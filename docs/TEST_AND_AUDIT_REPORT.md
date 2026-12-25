# 合点 AI V9.2｜测试与审计报告

审计日期：2026-12-25  
范围：`source` 冻结源码、本地 fixture、离线证据脚本  
原则：不读取 `.env`，不发送公网付费请求，不把测试通过写成真人证据

## 结论

- TypeScript：`packages/contracts`、`packages/spatial-core`、`apps/api`、`apps/web` 四个工作区类型检查通过；API `tsc -p tsconfig.build.json` 通过。
- 自动化测试：API **131 项**、`spatial-core` **7 项**、Web **76 项**，合计 **214 项通过，0 项失败**。
- 本轮新增：`apps/api/test/nl-regression.test.ts` **25 项**；`apps/api/test/static-cache.test.ts` **4 项**；`apps/web/test/fairness-stats.test.ts` **5 项**（统计检验、路线反事实与研究审计包导出）；`apps/web/test/v92-polish.test.ts` 扩充至 **11 项**。
- `node scripts/verify-evidence.mjs`：通过。它只读取仓库内路线档案和契约函数，不访问地图服务。
- `verify-v9.mjs`：双端验收脚本已保留为可运行入口，包含浏览器 fixture、响应式截图、Canvas 像素检查、房间拒绝/撤回/改约/重新接受/定案和导航 URI 断言；本次报告未把该浏览器录制脚本冒充为 214 项单元回归。

## TypeScript 检查

| 工作区 | 命令 | 结果 |
| --- | --- | --- |
| `packages/contracts` | `node ../../node_modules/typescript/bin/tsc --noEmit` | 通过 |
| `packages/spatial-core` | `node ../../node_modules/typescript/bin/tsc --noEmit` | 通过 |
| `apps/api` | `node ../../node_modules/typescript/bin/tsc --noEmit` | 通过 |
| `apps/api` build | `node ../../node_modules/typescript/bin/tsc -p tsconfig.build.json` | 通过 |
| `apps/web` | `node ../../node_modules/typescript/bin/tsc --noEmit` | 通过 |

## 自动化测试清单

### API：131 项

| 文件 | 通过 |
| --- | ---: |
| `assistant.test.ts` | 6 |
| `care.test.ts` | 9 |
| `correctness.test.ts` | 9 |
| `evaluation.test.ts` | 3 |
| `frontier.test.ts` | 4 |
| `integration.test.ts` | 25 |
| `mcp.test.ts` | 4 |
| `nl-regression.test.ts` | 25 |
| `qianyu-recovery.test.ts` | 5 |
| `recommendation.test.ts` | 6 |
| `security.test.ts` | 7 |
| `static-cache.test.ts` | 4 |
| `store.test.ts` | 4 |
| `upgrade.test.ts` | 14 |
| `v5-contract.test.ts` | 5 |
| `warmup.test.ts` | 1 |

### Spatial core：7 项

`spatial.test.ts`：网格、预算中位数、负担与方差、生活圈覆盖、帕累托、几何并集、微行程。

### Web：76 项

| 文件 | 通过 |
| --- | ---: |
| `beijing1-case.test.ts` | 9 |
| `chengdu-case.test.ts` | 1 |
| `fairness-stats.test.ts` | 5 |
| `frontier.test.ts` | 8 |
| `place-text.test.ts` | 2 |
| `projection.test.ts` | 4 |
| `trajectory.test.ts` | 18 |
| `v5-evidence.test.ts` | 10 |
| `v51-qianyu-wording.test.ts` | 8 |
| `v92-polish.test.ts` | 11 |

## 新增离线自然语言回归

固定北京时间 `2026-12-24T09:00:00+08:00`，覆盖：

- 缺时间、今晚七点、明晚六点半、周六中午缺钟点与十二点；
- 北京、上海、杭州、成都、深圳、武汉、南京，多城市和缺城市拒猜；
- 地铁/公交、驾车、自驾、骑行、步行，合聚与合栖；
- 30/45 分钟、1 小时、1 分钟和 0 分钟边界；
- 长辈、少换乘、少走路、安静茶馆/咖啡馆、川菜包间；
- 原提议店名、同名分店停止自动继续、不生成 POI 编号；
- 模型超时、非 JSON、非法交通方式、模型杜撰字段时回到规则解析；
- 降级后城市、成员和交通方式保持规则结果，不静默采用模型冲突字段。

## 静态资源回归

临时目录写入虚拟 `index.html`、带哈希资产、普通资产和根图标：

- `assets/main-BUWxEv_I.js` 等带指纹资源：`public, max-age=31536000, immutable`；
- `index.html` 与 SPA 深链：`public, max-age=0, must-revalidate`；
- `favicon.svg`、`favicon.ico`、`og-cover.png`：`public, max-age=86400`；
- 缺失 `/assets/*`、脚本/样式/图片/字体/JSON 后缀和未知 API：真实 `404`，不回落 `index.html`。

## 离线证据与双端验收

`verify-evidence.mjs` 校验：

- 成都原店、首选、改乘的秒数、上限、可行数和高德接口计数；
- 五城 15 组、54 个样本人次、707 次实际高德请求、14/15 组优于几何中点、组均 10.92 分钟和中位 11.37 分钟；
- 合计最短对照的组均公平代价：合点全组平均多 3.72 分钟，最远者少 1.88 分钟；
- 关怀 6 组、4 组可配对、步行组均少 4.86 分钟，未将无解和数据不足填零；
- V7 另 8 组的三种基线。

`verify-v9.mjs` 是浏览器双端验收入口：使用无密钥 HTTP fixture，清空地图、模型、千舆环境变量；检查首页和房间在多个视口的布局、3D Canvas 非空且相机运动、候选标记、成员拒绝阻断、撤回、规则变更清空旧许可、重新接受、定案、导航 URI 和打印报告。

## 脱敏调用轨迹样本

以下是测试中允许公开的形状，不是生产账单。所有值均为 fixture、计数或状态，真实 Key 和真实用户地址均为空。

| 场景 | 脱敏轨迹 | 状态 | 记账 |
| --- | --- | --- | --- |
| Web 地理编码 | `POST /v3/geocode/geo {city:"测试市",address:"公共站点 A"}` | `status:"1"`，返回 fixture 坐标 | LBS fixture，不出公网 |
| Web 路线 | `GET /v3/direction/transit/integrated {origin:"grid-A",destination:"poi-test"}` | `status:"1"`，返回固定秒数 | 仅测试计数，不产生真实额度 |
| 官方 MCP 探活 | `POST /mcp initialize` → `POST /mcp tools/list` | `mcpState:"ok"` 或显式 `degraded` | 探活不写业务门店缓存 |
| 官方 MCP 找店 | `maps_around_search` → `maps_search_detail` | 轨迹保留工具名、参数摘要和回退来源 | 不替换路线核验 |
| 千舆等时圈 | `qianyu/isochrone task/submit` | `credits:0` 主评测；按需 fixture 可为 `reserved` | 预占不等于消耗 |
| 千舆画像 | `qianyu/profile task/status` | 观测日期与 `pending/complete` 分离 | 非实时客流，不填成员到店 |
| 专属地图 | `qianyu/personal-map` | 返回脱敏 deeplink 或无结果 | 无结果仍可用普通导航 |

## 计费与并发边界

主任务预算为常规路线等 LBS 64 次、基础搜索 3 次、天气 1 次；同键缓存和在途合并不重复发出。千舆主评测设置新增积分硬上限为 0，按需增强的本地预占参数为等时圈 250、画像 500、专属地图 1。账本区分 `reserve`、`consume`、`release` 和不确定回执恢复。

成都留档三轮实际发出：首轮 LBS 19、基础搜索 3、天气 0；同条件录制 0、0、0；改乘重算 26、2、0。首轮已经存在部分缓存命中，不能当作全冷成本。南京另有冷算 15.28 秒与同条件热算 2.55 秒，不能和成都调用数拼成单场报价。

## 仍未验证

- 付费收入、付费企业签约和商户核销结算均为 0；
- 214 项自动化通过不代表 214 场真人试用；
- 五城样本不代表全国、全城或所有时段；
- 500 米网格降低精确位置暴露，但不承诺绝对匿名；
- 千舆 500 米观测窗口不是实时客流，官方 MCP 探活不是业务找店成功；
- 冷算 P95、失败率、服务摊销单价和用户长期复用率，留待 12 周验证计划。
