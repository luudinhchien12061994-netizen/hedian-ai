# 合点 AI V9.2

## 快速核验入口

| 入口 | 用途 |
| --- | --- |
| [在线体验](https://47.110.60.37) | 公网现场体验；新题须现场重新实算 |
| `node scripts/verify-evidence.mjs` | 零依赖离线证据核账，秒级复核 |
| [四章方案](docs/HeDian-AI-V9.2-Proposal.md) · [答辩手册](docs/chief-defense-playbook-v92.md) · [提交清单](docs/submission-checklist-v92.md) · [审计报告](docs/TEST_AND_AUDIT_REPORT.md) | 方案、答辩、交付和回归证据 |

![TypeScript](https://img.shields.io/badge/TypeScript-5.9+-3178C6?logo=typescript&logoColor=white)
![Automated Tests](https://img.shields.io/badge/automated%20tests-214%20passing-2ea44f)
[![Live HTTPS](https://img.shields.io/badge/live%20HTTPS-47.110.60.37-0a66c2)](https://47.110.60.37)
[![GitHub Repo](https://img.shields.io/badge/GitHub-hedian--ai-181717?logo=github)](https://github.com/luudinhchien12061994-netizen/hedian-ai)
[![MIT License](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)

**不替最远的人沉默，也不替绕路的人慷慨。**

合点 AI 在大家还没定去哪儿时，逐人核对高德路网，让组织者看清换店后谁要多走。超出个人或全组约定就排除；约定内仍需绕路的独立成员本人许可。房主不能代签，改约或改乘重算会让旧许可失效。

公网体验：[https://47.110.60.37](https://47.110.60.37)（在线环境可能与本地冻结源码版本不同；现场评委新题须重新实算，不以历史留档冒充。）

## 核心主张与证据边界

产品解决的是“目的地还没定”的多人空间决策：先比较逐人路网与约束，再把许可交给受影响的成员，定案后将导航、打车和落客点入口回流高德。五城固定样本为 15 组、54 个路线样本人次；武汉线下两场为 11 人次参与、自报 10 人到店；当前付费收入为 0，无付费企业签约或商户核销结算。固定样本和软件回归不等于真人总体成功率，也不替代路线实时性核验。

![合点 AI 四层架构与高德全栈能力调用闭环图](docs/charts/chart-02-architecture.png)

![五城 15 组中点陷阱、公平代价与适老关怀实证图](docs/charts/chart-01-eval-fairness.png)

## 提交与演示导航

| 评审问题 | 材料 |
| --- | --- |
| 作品方案与评分 | [形式 B 四章作品方案](docs/HeDian-AI-V9.2-Proposal.md)，文末留有 Word/PDF 导出脚本插入 8 张截图的位置 |
| 90 秒、3 分钟与追问 | [首席复赛答辩手册](docs/chief-defense-playbook-v92.md) |
| 表单填报与交付核验 | [提交清单](docs/submission-checklist-v92.md) |
| 产品体验与离线复核说明 | [演示与验收](docs/v9-demo.md)、[最终彩排手册](docs/比赛最终彩排手册_V9.2.md) |
| 跨设备、实测与真人口径 | [真实试用与彩排档案](docs/真实试用与跨设备彩排_2026-12-23.md) |
| MCP 生态工具 | [本地 Skill 使用说明](skills/hedian-local/SKILL.md) |

## 仓库目录

| 目录 | 内容 |
| --- | --- |
| `apps/web` | React/Vite 交互界面、地图、协商和打印报告 |
| `apps/api` | Fastify API、SQLite、任务编排、权限、MCP 与高德适配 |
| `packages/contracts` | Zod 输入输出契约、草稿解析和许可比较 |
| `packages/spatial-core` | 网格、候选生成、评分、覆盖和帕累托纯函数 |
| `docs` | 四章方案、答辩手册、路线档案、图表和审计报告 |
| `scripts` | 离线证据校验、版本验收和本地启动脚本 |
| `skills` | 本地 MCP/Skill 使用说明 |

## 本地离线复核与回归（免密钥）

零依赖离线证据核账是秒级操作；完整安装、构建和运行仍需 Node.js 24、pnpm 11.7.0 及依赖安装。仓库不包含任何真实地图、模型或千舆密钥；默认回归使用离线 fixture，完整体验可在本地按授权配置环境变量。

```powershell
pnpm install --frozen-lockfile
pnpm --filter @hedian/api build
node scripts/verify-evidence.mjs
pnpm test
```

API 离线启动可使用空密钥和 `QIANYU_CREDIT_HARD_CAP=0`；不要把 `.env`、Cookie、邀请链接、真实地址、访问令牌或线上响应提交到仓库。公网 HTTPS 只展示当前部署，不保证与冻结源码同版本。

## 故障、安全与并发测试映射

| 风险 | 主要覆盖 | 证据入口 |
| --- | --- | --- |
| 静态资源缓存和真 404 | 哈希资源 immutable、HTML revalidate、缺失后缀 404 | `apps/api/test/static-cache.test.ts` |
| 自然语言降级 | 缺时间、相对时间、多城市、交通、预算、关怀、同名 POI、超时/非 JSON/非法模型结构 | `apps/api/test/nl-regression.test.ts` |
| 并发与缓存 | 同键请求合并、命中不重复 dispatch、物理间隔与过期 | `apps/api/test/store.test.ts`、`apps/api/test/integration.test.ts` |
| 额度与异步账本 | 千舆预占、成功消耗、明确失败释放、不确定回执恢复 | `apps/api/test/qianyu-recovery.test.ts` |
| 房间安全 | 来源校验、身份、一次性邀请、许可版本、拒绝阻断定案 | `apps/api/test/security.test.ts`、`apps/api/test/integration.test.ts` |
| 评分正确性 | 硬上限、帕累托、确定性权重、关怀和固定评测 | `apps/api/test/correctness.test.ts`、`apps/api/test/care.test.ts` |
| 前端回归 | 响应式布局、路线图层、状态流和证据文案 | `apps/web/test/*.test.ts` |

## 证据一览

| 证据 | 结果与范围 |
| --- | --- |
| 五城固定样本 `evaluation:v1` | 北京、上海、杭州、成都、深圳各 3 组，共 15 组、54 个路线样本人次；707 次实际高德请求。14 组最长行程短于几何中点，1 组更长；组均缩短 10.92 分钟。不是真人用户数 |
| V7 独立增测 | 另 8 组；离线脚本分别报告中点、合计最短与最小化最长行程三个基线，不并入五城总数 |
| 关怀评测 | 北京、上海、杭州各 2 组。6 组中 4 组完整配对，长辈出站步行组均少 4.86 分钟；1 组无解、1 组数据不足 |
| 真人 T01 | 北京 6 人跨城手机端跑通；独立 3、代填 2、房主 1，25 分 54 秒定案。参与者不在北京，不计线下到店 |
| 真人 T02 | 武汉光谷 6 人：独立 5、房主 1，16 分 33 秒定案；19:30 出发、20:14 集合，自报 5 人到店 |
| 真人 T03 | 武汉跨区 5 人：独立 4、房主 1，10 分 33 秒定案。需本人许可的 2 位独立成员分别多走 28:18、19:45 且自主接受；最远少 5:02，全组合计多 39:42，自报 5 人全部到店 |

五城评测的组级配对检验：相对几何中点平均节省 10.92 分钟，Bootstrap 95% CI `[6.46, 15.40]` 分钟、精确 Wilcoxon `p = 0.0012`；相对合计最短门店平均节省 1.88 分钟，95% CI `[0.34, 3.84]` 分钟、`p = 0.0156`。PoF 定义为首选/合计最短全组总用时比，均值 `1.0375`、最大 `1.1709`（深圳第 1 组）。它描述固定 15 组配对样本的不确定性，不代表全城或全国因果外推。

评测页研究审计包支持 CSV、JSON、Markdown 导出；路线秒数反事实实验只基于 8 组已核验原始矩阵扫描 α 与个人上限，不等同生产 `rankScores`。拒绝后可按需呈现许可最少、最大绕行降幅优先的备选，不暴露拒绝者；切换后仍按原版本重新协商。价值测算台分列调用成本和企业行政 ROI 情景，实际付费收入仍为 0，ROI 是参数可调估算而非已验证收益。

武汉线下两场共 11 人次参与，自报 10 人到店。内部武汉光谷 3 人仿真只验拒绝、撤回和重新接受状态，不计真人。到店与复用意愿均为参与者自报，不代表导航点击、定位签到、核销或付费。当前收入为 0，无付费企业签约、无商户核销结算。

## Windows 快速启动

需要 Node.js 24、pnpm 11.7.0。首次会按锁文件安装依赖并构建，可能需要网络或本机依赖缓存。

1. 双击 `Start-Hedian.cmd`。
2. 浏览器打开 `http://127.0.0.1:3009/`；这是仅本机地址。停止服务用终端 `Ctrl+C`。
3. 首页北京、成都留档演示可在无高德密钥时查看；`scripts/start-local.mjs` 已按 `^9.` 校验本地服务版本（兼容 `9.2.0`）。

## 离线证据复核

进入仓库 `source` 目录运行：

```powershell
node scripts/verify-evidence.mjs
```

读取 [成都逐人路线](docs/chengdu-run.json)、[五城固定样本](apps/api/src/evaluation.json)、[关怀评测](apps/api/src/evaluation-care.json) 和 [V7 增测](docs/v7-trials.json)，调用项目内筛选函数，核算阈值、秒数与三种基线。不安装依赖、不请求地图。结果使用留档时的路网估计。

## 本地实算与验证

环境为 Node.js 24、pnpm 11.7.0。在 `source` 中复制 `.env.example` 为 `.env`，填写获授权使用的 `AMAP_WEB_KEY`、`AMAP_JS_KEY`、`AMAP_JS_SECURITY_CODE`。模型与千舆为可选项；演示可将 `QIANYU_CREDIT_HARD_CAP=0`，并将 `AUTO_WARMUP_PRESETS=false`。

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm start
```

通用 `pnpm start` 默认端口 3001，Windows 启动器用 3009。若 API 已在 3009 运行，修改本地运行端口后再打开页面。请勿把 `.env`、邀请链接、Cookie 或真机录屏中的个人通知打入公开包。在线实算消耗普通地图请求额度；超时、无解和降级均如实记录。

## 本轮只读回归

2026 年 12 月 25 日在本地源码运行：`node scripts/verify-evidence.mjs` 通过；contracts、spatial-core、api、web 四个 TypeScript 工作区及 API 构建类型检查通过；API **131** 项、spatial-core **7** 项、web **76** 项，共 **214** 项自动化测试通过，0 项失败。自动化测试数不是真人试用数。离线结果不等于新时间或新地点的当前路线。完整分项见 [TEST_AND_AUDIT_REPORT.md](docs/TEST_AND_AUDIT_REPORT.md)。

## 代码与证据索引

| 复核点 | 入口 |
| --- | --- |
| 任务草稿与门店分店核对 | [draft 解析](packages/contracts/src/draft.ts)、[地点选择器](apps/web/src/features/places/VenuePicker.tsx) |
| 搜索、路线、预算和候选评分 | [求解编排](apps/api/src/engine.ts)、[空间内核](packages/spatial-core/src/index.ts)、[共享比较规则](packages/contracts/src/comparison.ts) |
| 高德 REST、MCP、千舆与安全代理 | [Web 服务适配](apps/api/src/amap.ts)、[官方 MCP 找店轨迹](apps/api/src/assistant.ts)、[千舆适配](apps/api/src/qianyu.ts)、[启动探活与代理](apps/api/src/server.ts) |
| 许可、身份和房间状态 | [房间规则](apps/api/src/rooms.ts)、[定案服务](apps/api/src/server.ts)、[协商面板](apps/web/src/features/spatial/AgreementPanel.tsx) |
| 候选和权重账单 | [前端复算](apps/web/src/features/spatial/ResultsPanel.tsx)、[成都路线档案](docs/chengdu-run.json) |
| 五城、关怀、增测 | [evaluation:v1](apps/api/src/evaluation.json)、[evaluation-care](apps/api/src/evaluation-care.json)、[v7-trials](docs/v7-trials.json) |

业务源码随赛事版本冻结；上述回归均为只读验证。
