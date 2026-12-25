// 合点 AI 全站叙事、评委导览与价值页文案（唯一口径，见 sprint/v4/plan.md 第 1 节）。
// 负责人：Claude。视觉组件（Antigravity）只读这里的内容，不在组件里另写主张或数字。
//
// 数字规则：
// - 这里不写死任何实测数字。评测数字一律由 evaluationFacts() 从 /api/v1/evaluation 实时计算；
//   导览里的实时数字由组件从当前计算结果填进 {占位}，缺任何一个占位就退回不含数字的 body。
// - 产品参数（如换乘折算分钟、关怀上限）只引用 @hedian/contracts 导出的常量，不在文案里重复。
import type { Evaluation, Preset } from "@hedian/contracts";

export const CHENGDU_EXAMPLE =
  "成都，明天 18:30 出发。小林从龙泉驿站乘地铁，最多 79 分钟。小周从犀浦站开车，最多 79 分钟。阿陈从春熙路站骑车，最多 62 分钟。我们想喝茶，群里提议尚东茶楼。";

/* ------------------------------------------------------------------ 品牌 */

export const BRAND = {
  name: "合点 AI",
  claim: "不替最远的人沉默",
  hook: "也不替绕路的人慷慨。",
  opening: ["别总让那个说“都行”的人，", "走最远的路。"],
  tagline: "多人出行的空间公平引擎",
  oneLiner:
    "按各自的出发地和交通方式，比较换一家店后，每个人要多走或少走多久。",
} as const;

/* ------------------------------------------------------------ 三个记忆点 */

export type MemoryAnchor = {
  id: "midpoint-trap" | "time-aa" | "farthest-first";
  tag: string; // 评委能脱口复述的短语
  title: string;
  body: string;
  /** 需要配评测数字的记忆点，组件用 evaluationClaims() 填充 */
  withEvidence?: boolean;
};

export const MEMORY_ANCHORS: MemoryAnchor[] = [
  {
    id: "midpoint-trap",
    tag: "地图中点 ≠ 路上中点",
    title: "直线中点陷阱",
    body: "地图上取的中点不认识河流、换乘和路况。离中点几百米之差，可能就是某个人多坐半小时地铁。合点比的是每个人的真实路线，不是直线距离。",
    withEvidence: true,
  },
  {
    id: "time-aa",
    tag: "时间 AA 制",
    title: "公平账单",
    body: "吃饭可以 AA，路上的时间也该摊开算。每个人按自己的交通方式实算：要花几分钟、占自己能接受时间的多少、换乘几次、步行多久，全部摆上桌，由大家一起决定。",
  },
  {
    id: "farthest-first",
    tag: "最远者优先",
    title: "先照顾最远的人",
    body: "先排除不满足时间和关怀等硬约束的地点，再综合比较最大相对负担、个人差距和平均负担。最久的人和负担最大的人可能不同。",
  },
];

/* -------------------------------------------------------------- 怎么算的 */

export const HOW_IT_WORKS = [
  {
    step: "01",
    title: "每人说出出发片区、交通方式和时间上限",
    body: "位置只精确到 500 米网格。公交、驾车、骑行、步行各按各的算；带长辈、带娃或行动不便的成员可以开启关怀出行。",
  },
  {
    step: "02",
    title: "高德真实路网，逐人实算",
    body: "从几何中位数、按时间预算加权的中位数和网格采样里挑出种子，搜索周边公共地点，再为每位成员查询真实路线。",
  },
  {
    step: "03",
    title: "最远者优先排序，三种选法并排对照",
    body: "先核验个人时间与关怀上限，优先展示很难再让一人获益而不增加他人负担的地点。对照原店、直线中点和合计用时最短的方案，成员投票，房主确认后用高德导航。",
  },
] as const;

/* -------------------------------------------------------------- 场景阶梯 */

export type ScenarioId = "friends" | "family" | "home" | "team" | "platform";

export type Scenario = {
  id: ScenarioId;
  label: string;
  who: string;
  pain: string;
  answer: string;
  value: "社会价值" | "商业价值" | "社会与商业";
};

export const SCENARIOS: Scenario[] = [
  {
    id: "friends",
    label: "朋友聚会",
    who: "住在不同片区的朋友、同学、同事",
    pain: "总有一个人住得最远，每次都是他在路上",
    answer: "逐人实算，先压低最远那个人的时间",
    value: "社会与商业",
  },
  {
    id: "family",
    label: "家庭团圆 · 关怀出行",
    who: "长辈、带娃的家庭、行动不便的亲人",
    pain: "多一次换乘、出站多走十分钟，对长辈和推婴儿车的人都是负担",
    answer: "换乘次数和出站后的步行按关怀上限计算，并给出开启前后的对照",
    value: "社会价值",
  },
  {
    id: "home",
    label: "双职工安家 · 通勤 AA",
    who: "两个人在不同片区上班的家庭",
    pain: "房子选在一个人的公司旁边，另一个人天天多通勤",
    answer: "两个人的通勤都计入，并核验 15 分钟生活圈",
    value: "社会价值",
  },
  {
    id: "team",
    label: "团队团建 · 企业",
    who: "跨区团队的行政与组织者",
    pain: "成员分散在全城，凭感觉定点，住得远的人不好意思说",
    answer: "一次比较全员路线，导出可交付的团队出行公平报告",
    value: "商业价值",
  },
  {
    id: "platform",
    label: "能力输出 · MCP / Skill",
    who: "地图、本地生活平台与 AI 助手",
    pain: "「目的地还没定」这一步发生在地图之外",
    answer: "以 MCP 工具与 Skill 输出公平选址能力",
    value: "商业价值",
  },
];

/** 示范卡按场景分组。优先看 presetId，其次看成员是否带关怀、人数和模式。 */
export function scenarioOfPreset(p: Preset): Exclude<ScenarioId, "platform"> {
  const id = p.presetId.toLowerCase();
  const hasCare = p.anchors.some((a) => Boolean((a as Record<string, unknown>).care));
  if (id.includes("family") || hasCare) return "family";
  if (id.includes("team") || p.anchorCount >= 6) return "team";
  if (p.mode === "hexie") return "home";
  return "friends";
}

/* ---------------------------------------------------------- 高德能力链 */

export type Capability = {
  provider: string;
  items: string[];
  role: string;
  cost: string;
  qianyu?: boolean;
};

export const CAPABILITIES: Capability[] = [
  {
    provider: "高德 Web 服务",
    items: ["地理 / 逆地理编码", "输入提示", "周边搜索", "距离矩阵", "公交 · 驾车 · 骑行 · 步行路线", "天气预报"],
    role: "逐人实算的底座：页面上的每一个分钟数都来自这里",
    cost: "普通额度；持久化缓存、同查询单飞合并、全局限速队列",
  },
  {
    provider: "高德 JS API 2.0",
    items: ["3D 沙盘", "路线与轨迹推演", "可达范围叠加"],
    role: "把每个人的差距画在地图上",
    cost: "浏览器用公开 Key，安全码由服务端代理附加",
  },
  {
    provider: "高德官方 MCP Server",
    items: ["AI 找店", "调用链逐步可查"],
    role: "大模型 + 高德真实数据，围绕公平点找具体的店",
    cost: "MCP 不可用时降级到 Web 服务",
  },
  {
    provider: "千舆 · 等时圈 isochrone",
    items: ["成员官方可达边界（前 3 位）", "多人可达交集"],
    role: "看清成员在时限内真正能到哪里；作空间参照，准入与排序仍按逐人路线",
    cost: "250 积分 / 人，结果缓存 30 天",
    qianyu: true,
  },
  {
    provider: "千舆 · 单地点画像",
    items: ["候选周边 500 米到访人群规模（观测窗口）", "性别 · 年龄段 · 职业结构"],
    role: "到访规模按 log10(设备数) ÷ 6 归一为活力值，只在同组候选都有数据时计权；不是实时客流",
    cost: "500 积分 / 地点，结果缓存 30 天",
    qianyu: true,
  },
  {
    provider: "千舆 · 专属地图 personal_map",
    items: ["带真实 POI 的专属地图", "扫码直达高德 App"],
    role: "选定以后，导航、打车交回高德",
    cost: "1 积分 / 次，结果缓存 24 小时",
    qianyu: true,
  },
  {
    provider: "合点 MCP / Skill",
    items: ["公平选址工具", "JSON-RPC 2.0 试跑"],
    role: "让其他 AI 助手也能调用公平选址",
    cost: "复用同一套引擎与配额",
  },
];

/* ------------------------------------------------------- 隐私与积分透明 */

export const PRIVACY = [
  "成员位置只进入约 500 米网格的中心，不保存精确住址",
  "房间可选「隐藏 / 仅行政区 / 显示网格」三级位置揭示",
  "服务端按接收者裁剪他人的出发点、路线和导航链接；为了比较公平，行程分钟对成员可见",
  "公开广场卡片只输出公共地点与汇总指标",
] as const;

export const CREDIT_POLICY = [
  "默认计算只用高德普通 Web 服务，不消耗千舆积分",
  "千舆等时圈、客群画像、专属地图按需开启；结果缓存，同一网格重复查询不再扣费",
  "付费请求先预留、成功才结算、失败即释放，积分账本在页面上实时可见",
] as const;

/* ---------------------------------------------------------------- 价值页 */

export const VALUE = {
  social: {
    title: "社会价值：让少数人的不便先被看见",
    points: [
      {
        title: "照顾最远的人",
        body: "群体决策里，住得远的、没有车的人最容易吃亏，也最不好意思开口。合点把每个人的路上时间摊开，让这份不便在投票前就被看见。",
      },
      {
        title: "关怀出行",
        body: "长辈、带娃的家庭和行动不便的亲人：换乘次数和出站后的步行按关怀上限计算——只限制约见地点能改变的部分，从家走到车站那段不论约在哪都一样。超限的地点直接写明原因，并给出开启关怀前后的对照。",
      },
      {
        title: "通勤 AA",
        body: "双职工家庭选住处时，两个人的通勤都被计入，不默认牺牲其中一方；同时核验 15 分钟生活圈。",
      },
      {
        title: "隐私优先",
        body: "位置只到 500 米网格，房间可只显示行政区。协商公平，不必交出家庭住址。",
      },
    ],
    note: "关怀上限是产品参数，只控制步行时长与换乘次数，不代表已核验电梯或无障碍设施。",
  },
  business: {
    title: "谁愿意为跨区选址付费？",
    thesis:
      "企业行政为跨区团建选场地，既要说明大家各走多久，也要处理临时改乘。合点把原提议、逐人时间变化和集合安排整理成团队报告。第一步是验证组织者能否更快定下地点，下一次是否还愿意使用。以下付费方式均待试点验证。",
    payers: [
      {
        who: "企业行政与团建组织者",
        buys: "跨区团队的聚会、团建场地与办公选址比较，附团队出行公平报告（逐人通勤、三种选法对照、关怀约束、隐私说明）",
        settle: "按项目或席位订阅，交付经授权的团队出行公平报告",
        metric: "建局至定案耗时（含等待）、独立加入人数、30 天组织者复用率",
      },
      {
        who: "跨校社团与活动组织者",
        buys: "重复活动的出行条件核对、临时改乘重算与匿名复盘",
        settle: "先免费验证复用需求，再访谈组织者是否愿意按场付费",
        metric: "按期定案场次、取消与未回复场次、组织者再次使用次数",
      },
      {
        who: "地图、本地生活平台与 AI 助手",
        buys: "多人公平选址能力本身（产品内可试跑 MCP 工具调用）",
        settle: "以 MCP 工具与 Skill 按调用量或合作方式输出",
        metric: "外部调用量、调用后的路线与专属地图生成率",
      },
    ],
    principle:
      "先核验全员可达性与个人上限，再用相对负担和可比的场景数据排序。商业合作不能改变候选集与名次。",
    cost: "按每轮求解分别记录常规检索、路线请求、缓存命中和千舆积分。试点时将服务开销与组织者节省的时间一起核算。",
  },
  stage: {
    title: "当前阶段（如实标注）",
    body: "已完成公网部署、五城 15 组固定样本评测，以及武汉 2 场线下真实聚餐（11 人次参与、自报 10 人到店）与北京 1 场跨城手机跑通；尚未测得大规模外部用户采纳率，目前没有付费用户、商户核销或收入。",
    steps: [
      "计划邀请朋友聚餐、家庭聚会、跨区团队各 5 场，记录原提议和确认耗时，保留无解和取消的场次。",
      "活动后由房主自愿回访，分别统计实际选择、取消和未答复。导航点击单独统计。",
      "30 天后核对组织者是否再次使用，并了解团队报告、模板与留存的付费意愿。",
    ],
  },
} as const;

/* ---------------------------------------------------------- 首页叙事结构 */

export type StoryCta = { id: "tour" | "demo" | "create"; label: string; hint: string };

export const STORY = {
  hero: {
    title: BRAND.claim,
    subtitle: BRAND.hook,
    body: BRAND.oneLiner,
    ctas: [
      { id: "tour", label: "评委导览", hint: "工作台分章导览" },
      { id: "demo", label: "北京四人示范", hint: "北城与南城存档对照" },
      { id: "create", label: "建我自己的局", hint: "同城 2 到 12 人" },
    ] satisfies StoryCta[],
  },
  problem: {
    kicker: "问题",
    title: "群里一句「找个中间点」，最远的人要多花多久？",
    paragraphs: [
      "周五晚上，四个朋友在群里约饭。有人说「找个中间点吧」，于是有人在地图上点了一下。",
      "可地图上的中点不认识河流、换乘和晚高峰。离中点几百米之差，可能就是某个人多坐半小时地铁。住得最远的人常常不好意思开口。",
      "合点换一种问法：不问「哪里离大家都近」，而问「去哪里，最远的那个人也不吃亏」。",
    ],
  },
  anchorsTitle: "三句话记住合点",
  howTitle: "怎么算的",
  scenariosTitle: "同一个引擎，照顾不同的「最远的人」",
  capabilitiesTitle: "高德与千舆能力在同一个决定里各管一段",
  evidenceTitle: "多城固定样本 · 路线估算对照",
  valueTitle: "谁受益，谁付费",
  privacyTitle: "隐私与积分，都摆在明处",
  closing: { title: BRAND.hook, body: "选定以后，导航、打车和专属地图都交回高德。" },
} as const;

/* ------------------------------------------------------- 评测数字（实时） */

export type EvaluationFacts = {
  cities: string[];
  groups: number;
  members: number;
  amapCalls: number;
  qianyuCredits: number;
  pairs: number;
  better: number;
  tied: number;
  worse: number;
  meanSaving: number | null; // 比直线中点，最远者平均少花的分钟
  medianSaving: number | null;
  best: { label: string; minutes: number } | null; // 单组最多
  worst: { label: string; minutes: number } | null; // 合点更差的组（minutes 为多花的分钟，正数）
  overLimit: { hedian: number; minTotal: number; midpoint: number; paired: number };
  vsMinTotal: { pairs: number; farthestSavingMean: number; extraTotalMean: number; sameChoice: number } | null;
};

const shortCity = (city: string) => city.replace(/市$/, "");
const groupLabel = (id: string, city: string) => {
  const n = /(\d+)$/.exec(id)?.[1];
  return n ? `${shortCity(city)}第 ${n} 组` : shortCity(city);
};

export function evaluationFacts(e: Evaluation): EvaluationFacts {
  const s = e.summary;
  const savings = e.groups.flatMap((g) =>
    g.top1?.maxMinutes != null && g.midpoint?.maxMinutes != null
      ? [{ label: groupLabel(g.id, g.city), minutes: g.midpoint.maxMinutes - g.top1.maxMinutes }]
      : [],
  );
  const best = savings.length ? savings.reduce((a, b) => (b.minutes > a.minutes ? b : a)) : null;
  const worstRow = savings.filter((v) => v.minutes < 0).sort((a, b) => a.minutes - b.minutes)[0];
  const paired = e.groups.filter(
    (g) => g.top1?.maxMinutes != null && g.minTotal?.maxMinutes != null && g.top1.totalMinutes != null && g.minTotal.totalMinutes != null,
  );
  return {
    cities: [...new Set(e.groups.map((g) => shortCity(g.city)))],
    groups: e.groups.length,
    members: e.groups.reduce((n, g) => n + g.members.length, 0),
    amapCalls: e.amapCalls,
    qianyuCredits: e.qianyuCredits,
    pairs: s.midpointPairs,
    better: s.better,
    tied: s.tied,
    worse: s.worse,
    meanSaving: s.meanMaxSaving,
    medianSaving: s.medianMaxSaving,
    best: best && best.minutes > 0 ? best : null,
    worst: worstRow ? { label: worstRow.label, minutes: -worstRow.minutes } : null,
    overLimit: { hedian: s.overLimit.top1, minTotal: s.overLimit.minTotal, midpoint: s.overLimit.midpoint, paired: s.overLimit.pairedMembers },
    vsMinTotal: paired.length
      ? {
          pairs: paired.length,
          farthestSavingMean: paired.reduce((n, g) => n + (g.minTotal!.maxMinutes! - g.top1!.maxMinutes!), 0) / paired.length,
          extraTotalMean: paired.reduce((n, g) => n + (g.top1!.totalMinutes! - g.minTotal!.totalMinutes!), 0) / paired.length,
          sameChoice: paired.filter((g) => g.top1!.name === g.minTotal!.name).length,
        }
      : null,
  };
}

const m1 = (v: number) => v.toFixed(1);

/** 评测结论的几种长度，供首页、导览、海报取用。 */
export function evaluationClaims(f: EvaluationFacts) {
  const headline =
    f.meanSaving != null
      ? `${f.cities.length} 城 ${f.groups} 组实测：比直线中点，最远的人平均少花 ${m1(f.meanSaving)} 分钟`
      : `${f.cities.length} 城 ${f.groups} 组实测`;
  const lines: string[] = [];
  lines.push(`${f.pairs} 组对照里 ${f.better} 组更优${f.tied ? `、${f.tied} 组持平` : ""}${f.worse ? `、${f.worse} 组更差` : ""}`);
  if (f.medianSaving != null) lines.push(`中位数少 ${m1(f.medianSaving)} 分钟${f.best ? `，单组最多少 ${m1(f.best.minutes)} 分钟（${f.best.label}）` : ""}`);
  if (f.worst) lines.push(`更差的一组如实保留：${f.worst.label}，最远者多 ${m1(f.worst.minutes)} 分钟`);
  lines.push(`直线中点让 ${f.overLimit.midpoint} 人次超出自己的时间上限，合点推荐 ${f.overLimit.hedian} 人次（共 ${f.overLimit.paired} 人次）`);
  if (f.vsMinTotal)
    lines.push(
      `和「只求总时最短」比：最远者平均少 ${m1(f.vsMinTotal.farthestSavingMean)} 分钟，全员合计平均多 ${m1(f.vsMinTotal.extraTotalMean)} 分钟；${f.vsMinTotal.pairs} 组里有 ${f.vsMinTotal.sameChoice} 组两者选中同一地点`,
    );
  const footnote = `${f.cities.join("、")}共 ${f.members} 人次，${f.amapCalls} 次高德请求，千舆 ${f.qianyuCredits} 积分；固定规则抽样，三种选法同一出发时间。`;
  return { headline, lines, footnote };
}

/* ------------------------------------------------------------- 评委导览 */

/** 页面元素上的 data-tour 取值；括号内为负责人（sprint/v4/plan.md 第 5 节）。 */
export const TOUR_ANCHORS = {
  decision:'decision',
  consent:'consent',
  presets: "presets", // 左栏示范卡（Claude · RoomPanel）
  members: "members", // 成员列表（Claude · RoomPanel）
  mapMidpoint: "map-midpoint", // 地图上「直线中点」开关或标记（Antigravity · SpatialMapCanvas）
  trajectory: "trajectory", // 路线回放条（Antigravity · SpatialMapCanvas）
  qianyuIso: "qianyu-iso", // 千舆等时圈图层开关（Antigravity · SpatialMapCanvas）
  top1: "top1", // 第一名卡片（Claude · ResultsPanel）
  bill: "bill", // 时间 AA 账单（Claude · ResultsPanel）
  baseline: "baseline", // 三种选法对照（Antigravity · BaselineCard）
  evaluation: "evaluation", // 实测评测入口（Antigravity · BaselineCard）
  chain: "chain", // 空间智能决策链（Antigravity · features/chain）
  frontier: "frontier", // 公平前沿图（Antigravity · features/frontier，Claude 挂进 ResultsPanel）
  tabQianyu: "tab-qianyu", // 结果区「周边人气」分页，内文口径为千舆 500 米到访规模（Claude · ResultsPanel）
  shopfinder: "shopfinder", // AI 找店（Antigravity · ShopFinderCard）
  tabExport: "tab-export", // 结果区「带到高德」分页（Claude · ResultsPanel）
  care: "care", // 关怀对照卡（Claude · ResultsPanel）
  report: "report", // 团队出行公平报告入口（Claude · ResultsPanel）
  value: "value", // 价值页入口（Antigravity · App 顶栏）
} as const;
export type TourAnchor = (typeof TOUR_ANCHORS)[keyof typeof TOUR_ANCHORS];

/**
 * 导览动作通过 window 事件广播，各负责人在自己的组件里监听并响应，互不依赖：
 *   window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: action }))
 * - launchPreset：App 进入对应场景的示范（只走已缓存结果，不新增千舆消耗）
 * - resultsTab：ResultsPanel 切换分页（fairness / qianyu / export）
 * - mapLayer：SpatialMapCanvas 打开对应图层
 * - open：App 打开对应面板或页面
 * 导览只做展示：不得自动点击「AI 找店」「生成专属地图」「千舆分析」等会产生调用或积分的按钮。
 */
export const TOUR_EVENT = "hedian:tour-action";
export type TourAction =
  | { kind: "launchPreset"; scenario: Exclude<ScenarioId, "platform">; city?: string }
  | { kind: "resultsTab"; tab: "fairness" | "qianyu" | "export" }
  | { kind: "mapLayer"; layer: "midpoint" | "trajectory" | "qianyuIso" }
  | { kind: "open"; panel: "baseline" | "evaluation" | "chain" | "value" | "report" };

export function dispatchTourAction(action: TourAction) {
  window.dispatchEvent(new CustomEvent<TourAction>(TOUR_EVENT, { detail: action }));
}

/** 导览实时数字。组件从当前结果、对照与评测计算；拿不到就不填。 */
export type TourFacts = Partial<{
  city: string;
  memberCount: string;
  top1: string;
  farthestName: string;
  farthestMinutes: string;
  gapMinutes: string;
  midpointFarthestName: string;
  midpointFarthestMinutes: string;
  savedVsMidpoint: string;
  devices: string;
  careName: string;
  careWalkWith: string;
  careWalkWithout: string;
  othersDelta: string;
  evalHeadline: string;
}>;

export type TourChapter = "看懂问题" | "看懂证据" | "看懂平台" | "看懂价值";

export type TourStep = {
  id: string;
  chapter: TourChapter;
  anchor: TourAnchor;
  title: string;
  /** 任何情况下都成立、不含实时数字的讲解 */
  body: string;
  /** 含 {占位} 的实时版本；所有占位都有值时才替换 body */
  live?: string;
  /** 进入本步前广播的动作 */
  action?: TourAction;
  /** 本步展示的平台能力（角标） */
  capability?: string;
};

export const TOUR_STEPS: TourStep[] = [
  {
    id: "members",
    chapter: "看懂问题",
    anchor: TOUR_ANCHORS.members,
    title: "北京四人约饭 · 公开站点示范",
    body: "四个人分散在不同片区。示范成员由房主代填，不算本人表态。真实组局中，房主可以私发专属邀请，让朋友接手原有席位。",
    action: { kind: "launchPreset", scenario: "friends", city: "北京" },
  },
  {
    id: "midpoint",
    chapter: "看懂问题",
    anchor: TOUR_ANCHORS.mapMidpoint,
    title: "直线中点陷阱：地图中点 ≠ 路上中点",
    body: "在地图上取四个人的直线中点，看起来最公平。但河流、换乘和路况会让它对某个人特别远。",
    live: "直线中点看起来公平，可去那里最远的{midpointFarthestName}要 {midpointFarthestMinutes} 分钟。",
    action: { kind: "mapLayer", layer: "midpoint" },
    capability: "高德 Web 服务 · 路线规划",
  },
  {
    id: "routes",
    chapter: "看懂问题",
    anchor: TOUR_ANCHORS.trajectory,
    title: "逐人实算：每条线都是高德返回的真实路线",
    body: "公交按预约时刻查询，驾车、骑行、步行各按各的方式算，时间口径在页面上标注。回放条按真实时长让四个人同时出发，谁先到、谁还在路上，一眼可见。",
    action: { kind: "mapLayer", layer: "trajectory" },
    capability: "高德 Web 服务 + JS API 2.0",
  },
  {
    id: "bill",
    chapter: "看懂问题",
    anchor: TOUR_ANCHORS.bill,
    title: "时间 AA 账单：最远者优先",
    body: "推荐地点不是离谁最近，而是让最远的人负担最轻、彼此差距最小。每个人的分钟数、占自己时间上限的比例都摊在桌面上。",
    live: "推荐「{top1}」：最远的{farthestName} {farthestMinutes} 分钟，快慢相差 {gapMinutes} 分钟。",
    action: { kind: "resultsTab", tab: "fairness" },
  },
  {
    id: "baseline",
    chapter: "看懂证据",
    anchor: TOUR_ANCHORS.baseline,
    title: "三种选法，同一组人并排对照",
    body: "直线中点、只求总时最短、合点推荐：同一组人、同一个出发时间，实测分钟并排摆出来。只求总时最短会让一个人多扛，合点用一点总时长换最远者和差距。",
    live: "比直线中点，最远的人少 {savedVsMidpoint} 分钟。",
    action: { kind: "open", panel: "baseline" },
    capability: "高德 Web 服务 · 对照实测",
  },
  {
    id: "frontier",
    chapter: "看懂证据",
    anchor: TOUR_ANCHORS.frontier,
    title: "公平前沿：每个被核验过的地点都在图上",
    body: "图上每个点都是这次逐人实算过的一个地点：横轴是全员路上合计，纵轴是最远那个人的分钟数，越往左下越好。被帕累托淘汰的点，总有别的地点让每个人都不更远；图下那句结论按本次实测分钟生成，合点推荐和「只求总时最短」各在哪里、差多少，直接对照。",
    action: { kind: "resultsTab", tab: "fairness" },
    capability: "高德 Web 服务 · 逐人核验",
  },
  {
    id: "evaluation",
    chapter: "看懂证据",
    anchor: TOUR_ANCHORS.evaluation,
    title: "多城公开站点的固定路线评测",
    body: "按固定规则在多个城市抽样组局，三种选法都用高德实测。合点更差的组也如实保留。",
    live: "{evalHeadline}。",
    action: { kind: "open", panel: "evaluation" },
  },
  {
    id: "chain",
    chapter: "看懂证据",
    anchor: TOUR_ANCHORS.chain,
    title: "空间智能决策链：这次计算到底做了什么",
    body: "每次计算都留下完整账目：生成了几个种子、找到多少地点、逐人核验多少次、淘汰多少、调用了哪些高德接口、命中多少缓存、花了多少千舆积分。",
    action: { kind: "open", panel: "chain" },
  },
  {
    id: "qianyu",
    chapter: "看懂平台",
    anchor: TOUR_ANCHORS.tabQianyu,
    title: "千舆：真实可达边界与周边人群",
    body: "千舆等时圈画出成员在时限内真正能到的范围（人多时展示前 3 位作空间参照，全员仍逐人核验路线）；千舆单地点画像统计候选周边 500 米在观测窗口内的到访设备规模与人群结构——这是一段时间的到访规模，不是实时客流。按 log10(设备数) ÷ 6 归一后作为活力值，只在同组候选都有画像时才计入排序。",
    live: "千舆观测窗口内，推荐点周边 500 米到访设备约 {devices} 台；它反映到访规模，不是此刻的实时客流。",
    action: { kind: "resultsTab", tab: "qianyu" },
    capability: "千舆 isochrone · 单地点画像",
  },
  {
    id: "shopfinder",
    chapter: "看懂平台",
    anchor: TOUR_ANCHORS.shopfinder,
    title: "AI 找店：大模型 + 高德官方 MCP",
    body: "主选址由高德 Web 服务核验。补充找店时，模型提取品类，高德 MCP 检索，合点再逐人查路线、核对绕行约定。模型或检索不可用时标明规则或 REST 降级。",
    action: { kind: "resultsTab", tab: "fairness" },
    capability: "高德官方 MCP Server",
  },
  {
    id: "export",
    chapter: "看懂平台",
    anchor: TOUR_ANCHORS.tabExport,
    title: "选定以后，交回高德",
    body: "千舆专属地图生成带真实 POI 的地图链接和二维码，手机扫码就能在高德里导航、打车；也能生成群分享的时间 AA 账单。",
    action: { kind: "resultsTab", tab: "export" },
    capability: "千舆 personal_map · 高德 URI",
  },
  {
    id: "care",
    chapter: "看懂价值",
    anchor: TOUR_ANCHORS.care,
    title: "关怀出行：带上长辈和孩子",
    body: "家庭团圆示范里有长辈和带娃的成员：换乘次数和出站后的步行按关怀上限计算。同一批路线再算一份不考虑关怀的排名，开启前后的差别一目了然，不多花一次调用。",
    live: "开启关怀后，{careName}的出站步行从 {careWalkWithout} 分钟变为 {careWalkWith} 分钟，其他人合计{othersDelta}。",
    action: { kind: "launchPreset", scenario: "family" },
  },
  {
    id: "team",
    chapter: "看懂价值",
    anchor: TOUR_ANCHORS.report,
    title: "团队团建：一份能交给行政的报告",
    body: "8 个人分散在全城，组织者一次比较全员路线，导出团队出行公平报告：逐人通勤、三种选法对照、关怀约束和隐私说明都在里面。",
    action: { kind: "launchPreset", scenario: "team" },
  },
  {
    id: "value",
    chapter: "看懂价值",
    anchor: TOUR_ANCHORS.value,
    title: "谁受益，谁付费，现在走到哪一步",
    body: "社会价值：让少数人的不便先被看见。商业价值：占住「目的地还没定」这一步，选定以后把出行交回高德。我们如实标注：目前还没有付费用户和收入。",
    action: { kind: "open", panel: "value" },
  },
];

export const DECISION_TOUR:TourStep[]=[
  TOUR_STEPS.find(s=>s.id==='members')!,
  {id:'comparison',chapter:'看懂问题',anchor:TOUR_ANCHORS.decision,title:'谁省了时间，谁承担了代价？',
    body:'本示范没有群友原店，以本轮合计最短的可行地点对照。真实建局可指定原店，逐人核对增减。最长行程变短，不代表全员都省时。',action:{kind:'resultsTab',tab:'fairness'}},
  {id:'permission',chapter:'看懂证据',anchor:TOUR_ANCHORS.consent,title:'在限额内，还要征得本人同意',
    body:'有原店时可设个人绕行上限。符合约定后，独立加入且行程增加的成员仍需本人接受。拒绝可换备选，重算或更新约定后旧表态失效。',action:{kind:'resultsTab',tab:'fairness'}},
  TOUR_STEPS.find(s=>s.id==='chain')!,
  TOUR_STEPS.find(s=>s.id==='shopfinder')!,
  {id:'organizer',chapter:'看懂价值',anchor:TOUR_ANCHORS.report,title:'从群聊意见到集合通知',
    body:'报告区分独立参与和代填，默认隐藏昵称及房名。定案后能看到建局至定案的时间；活动去向靠自愿回访核对，导航点击不等于到店。',action:{kind:'resultsTab',tab:'fairness'}},
];

/** 用实时数字填充导览文案；缺任何一个占位就返回 null，调用方退回 body。 */
export function fillTemplate(template: string, facts: TourFacts): string | null {
  let missing = false;
  const out = template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const v = (facts as Record<string, string | undefined>)[key];
    if (v == null || v === "") missing = true;
    return v ?? "";
  });
  return missing ? null : out;
}

/* --------------------------------------------------------------- 术语卡 */

export const GLOSSARY: { term: string; plain: string }[] = [
  { term: "体感负担", plain: "路线分钟数加上换乘和步行的折算；原始分钟数始终另列。折算参数是产品参数。" },
  { term: "时间上限", plain: "每个人自己能接受的最长路上时间。超过上限的地点不会被推荐。" },
  { term: "成员差距", plain: "同一个地点，最久和最快的人相差多少分钟。" },
  { term: "帕累托淘汰", plain: "如果总有别的地点让每个人都不更吃力，这个地点就被淘汰，不进入排名。" },
  { term: "500 米网格", plain: "成员位置只记录到约 500 米见方的格子中心，用来保护住址。" },
  { term: "关怀上限", plain: "长辈、带娃、行动不便的成员，换乘次数和出站后的步行不超过对应档位的上限；从家到车站那段不受限制。" },
  { term: "直线中点", plain: "把每个人的位置在地图上取平均得到的点，不考虑道路、河流和换乘。" },
];
