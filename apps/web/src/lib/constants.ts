import type { Care, Mode, Score, TravelMode, Weights } from "@hedian/contracts";
import { CARE_RULES } from "@hedian/contracts";

export const MEMBER_PALETTE = [
  "#0D9488", // Teal
  "#4F46E5", // Indigo
  "#E11D48", // Rose
  "#D97706", // Amber
  "#0284C7", // Sky
  "#7C3AED", // Violet
  "#059669", // Emerald
  "#EA580C", // Orange
] as const;

export const TRAVEL_MODE_META: Record<
  TravelMode,
  { label: string; short: string; defaultBudget: number; badgeBg: string }
> = {
  transit: {
    label: "公交地铁",
    short: "地铁/公交",
    defaultBudget: 75,
    badgeBg: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  driving: {
    label: "驾车出行",
    short: "驾车",
    defaultBudget: 60,
    badgeBg: "bg-teal-50 text-teal-700 border-teal-200",
  },
  bicycling: {
    label: "骑行漫游",
    short: "骑行",
    defaultBudget: 45,
    badgeBg: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  walking: {
    label: "步行可达",
    short: "步行",
    defaultBudget: 35,
    badgeBg: "bg-amber-50 text-amber-700 border-amber-200",
  },
};

export const HEJU_CATEGORIES = [
  { id: "food", label: "品质餐饮" },
  { id: "cafe", label: "咖啡茶叙" },
  { id: "culture", label: "看展文化" },
  { id: "shopping", label: "商圈综合体" },
  { id: "park", label: "公园绿地" },
] as const;

export const HEXIE_CATEGORIES = [
  { id: "market", label: "生鲜商超" },
  { id: "pharmacy", label: "药房医疗" },
  { id: "park", label: "社区公园" },
  { id: "transport", label: "轨道站点" },
] as const;

export const CATEGORY_LABELS: Record<string, string> = {
  food: "餐饮美食",
  cafe: "咖啡茶饮",
  culture: "文化展馆",
  shopping: "商业综合体",
  park: "公园绿地",
  market: "生鲜商超",
  pharmacy: "药房医疗",
  transport: "公共交通",
  region: "核心街区",
  residential:"住宅片区",
  other: "公共空间",
};

export const REVEAL_META = {
  grid: { label: "500m 隐私网格", desc: "向房间展示约500m网格中心与轨迹" },
  district: { label: "仅行政区", desc: "仅公开所在行政区，隐藏轨迹起点" },
  hidden: { label: "完全隐藏", desc: "仅参与公平计算，不向他人透露位置" },
} as const;

/** 关怀出行档位的界面文案。上限数字只取 @hedian/contracts 导出的产品参数，这里不重复写。 */
export const CARE_META: Record<Care, { label: string; short: string; badge: string; hint: string }> = {
  elder: { label: "长辈同行", short: "长辈", badge: "border-rose-200 bg-rose-50 text-rose-700", hint: "少走路、少换乘" },
  child: { label: "带娃 / 推婴儿车", short: "带娃", badge: "border-amber-200 bg-amber-50 text-amber-800", hint: "控制步行与换乘" },
  mobility: { label: "行动不便", short: "行动不便", badge: "border-violet-200 bg-violet-50 text-violet-700", hint: "尽量直达、步行最短" },
};
export const CARE_DISCLAIMER = "关怀上限是产品参数，只控制步行时长与换乘次数，不代表已核验电梯或无障碍设施。";
/** 候选端步行：合聚是「出站后走到地点」，合栖是「从住处走到车站」。 */
export const candidateSideWalkLabel = (mode: Mode) => (mode === "heju" ? "出站步行" : "到站步行");
/** 例：「换乘 ≤1 次、出站步行 ≤8 分钟」，数字取自契约里的 CARE_RULES。 */
export function careRuleText(care: Care, mode: Mode = "heju") {
  const r = CARE_RULES[care];
  return `换乘 ≤${r.maxTransfers} 次、${candidateSideWalkLabel(mode)} ≤${r.maxWalk} 分钟`;
}
/**
 * 关怀成员的公交方案来自高德同一次返回的第几套（后端只对经过关怀择优的路线给出）。
 * 例：「按关怀上限选用高德第 4/5 套方案」。没有字段时返回空串，不做推断。
 */
export function carePlanText(route: { planIndex?: number; planCount?: number }) {
  if (route.planIndex == null) return "";
  const of = route.planCount ? `/${route.planCount}` : "";
  return route.planIndex === 0 ? `高德首选方案${of ? `（共 ${route.planCount} 套）` : ""}` : `按关怀上限选用高德第 ${route.planIndex + 1}${of} 套方案`;
}

export const COMPUTE_STAGES = [
  { key: "accepted", label: "任务启动" },
  { key: "geocoding", label: "核对出发地" },
  { key: "candidate_generation", label: "生成候选区" },
  { key: "matrix_screening", label: "路网粗筛" },
  { key: "poi_enrichment", label: "筛选好地点" },
  { key: "weather_enrichment", label: "结合天气" },
  { key: "qianyu_enrichment", label: "周边到访规模" },
  { key: "ranking", label: "公平排序" },
] as const;

export function getCategoriesForMode(mode: Mode) {
  return mode === "heju" ? HEJU_CATEGORIES : HEXIE_CATEGORIES;
}

/* ------------------------------------------------ V5：可复算数值账单与证据透明 */
// 只读 API 已返回的字段。V5 新增的契约字段（confidenceNote / summary / suggestions /
// evidenceDeterministic / summarySource）一律按可选读取，后端未提供时按已有字段诚实推导。

type Freshness = "fresh" | "stale" | "unavailable" | "ignored";
type ScoreKey = keyof Weights;

/** 公平目标 J 的各项，与 packages/spatial-core rankScores() 的求和顺序一致。 */
export const SCORE_TERMS: ReadonlyArray<{
  key: ScoreKey;
  label: string;
  plain: string;
  core: boolean;
}> = [
  { key: "tMax", label: "最远者预算占比", plain: "路上最久的人用掉本人时间上限的比例", core: true },
  { key: "variance", label: "归一化方差", plain: "各人预算占比的离散程度", core: true },
  { key: "range", label: "成员极差", plain: "预算占比最高与最低之差", core: true },
  { key: "tMean", label: "平均预算占比", plain: "全员预算占比的平均值", core: true },
  { key: "weather", label: "天气", plain: "按天气预报的室外惩罚（0 为无影响）", core: false },
  {
    key: "vibrancy",
    label: "周边到访规模（千舆）",
    plain: "活力值 = log10(周边 500 米观测窗口内到访设备数) ÷ 6（上限 1）；计入 1 − 活力值，到访规模越大惩罚越小。是一段时间的到访规模，不是实时客流",
    core: false,
  },
  { key: "preference", label: "偏好匹配", plain: "计入 1 − 匹配度，越符合偏好惩罚越小", core: false },
  { key: "livingCircle15", label: "15 分钟生活圈", plain: "计入 1 − 覆盖率，仅合栖模式启用", core: false },
];

export type LedgerRow = {
  key: ScoreKey;
  label: string;
  plain: string;
  core: boolean;
  /** API 返回的原始指标值；该项无数据时为 null */
  value: number | null;
  /** 实际进入求和的惩罚项（活力、偏好、生活圈取 1 − 值） */
  term: number | null;
  weight: number;
  contribution: number;
  enabled: boolean;
};

function scoreValue(score: Score, key: ScoreKey): number | null {
  switch (key) {
    case "tMax": return score.tMax;
    case "variance": return score.variance;
    case "range": return score.range;
    case "tMean": return score.tMean;
    case "weather": return score.weatherPenalty;
    case "vibrancy": return score.vibrancy;
    case "preference": return score.preferenceMatch;
    case "livingCircle15": return score.livingCircle15;
  }
}

/**
 * 把一个候选的公平评分 J 拆成「指标值 × 本轮权重 = 贡献」逐项账单。
 * 求和规则与 spatial-core 完全一致：缺数据的项按 0 惩罚（活力等为 1 − 0），但其权重本身已被引擎置 0。
 * `reproducible` 表示前端按 API 数值重算的合计与 API 返回的 J 一致（误差 < 1e-6）。
 */
export function scoreLedger(score: Score, weights: Weights) {
  const rows: LedgerRow[] = SCORE_TERMS.map((t) => {
    const value = scoreValue(score, t.key);
    const inverted = t.key === "vibrancy" || t.key === "preference" || t.key === "livingCircle15";
    const term = value == null ? null : inverted ? 1 - value : value;
    const weight = weights[t.key] ?? 0;
    const contribution = (inverted ? 1 - (value ?? 0) : value ?? 0) * weight;
    return { ...t, value, term, weight, contribution, enabled: weight > 0 };
  });
  const sum = rows.reduce((n, r) => n + r.contribution, 0);
  return { rows, sum, total: score.total, reproducible: Math.abs(sum - score.total) < 1e-6 };
}

/** 账单里指标值的展示格式：占比类用百分比，方差保留 4 位，其余 3 位小数。 */
export function formatLedgerValue(key: ScoreKey, value: number | null): string {
  if (value == null) return "无数据";
  if (key === "tMax" || key === "tMean" || key === "range" || key === "livingCircle15") return `${(value * 100).toFixed(1)}%`;
  if (key === "variance") return value.toFixed(4);
  return value.toFixed(3);
}

/** 某项权重为 0 时的原因，按引擎真实规则说明，不猜测。 */
export function disabledTermReason(key: ScoreKey, mode: Mode, weather?: Freshness): string {
  if (key === "livingCircle15") return mode === "hexie" ? "同组候选生活圈数据不全，本轮未计权" : "仅合栖（双人选片区）启用";
  if (key === "weather" && weather === "ignored") return "本轮设置为不考虑天气";
  if (key === "weather" && (weather === "fresh" || weather === "stale"))
    return "已取得天气预报，但同组有候选缺少可比的室外步行暴露数据（如路线缺少步行分段，或候选为片区中心），本轮未计权，其余权重重新归一";
  if (key === "vibrancy")
    return "同组候选的千舆到访画像不全（千舆为按需增强），本轮未计权；只有同组每个候选都有画像时才计入，避免缺数据的地点因此占便宜";
  if (key === "weather" || key === "preference") return "同组候选该项数据不全，本轮未计权，其余权重重新归一";
  return "本轮权重为 0";
}

const STATUS_TEXT: Record<"poiEnrichment" | "weather" | "qianyu", { label: string; text: Record<Freshness, string> }> = {
  poiEnrichment: {
    label: "地点详情",
    text: { fresh: "已用高德周边搜索补全", stale: "来自持久化缓存", unavailable: "本轮未取得，不影响路线分钟", ignored: "本轮未补全" },
  },
  weather: {
    label: "天气",
    text: { fresh: "已取得高德天气预报", stale: "来自缓存，按需刷新", unavailable: "本轮未取得，天气项未计权", ignored: "按设置不考虑天气" },
  },
  qianyu: {
    label: "千舆增强",
    text: { fresh: "已加载（缓存命中不重复扣费）", stale: "来自缓存，同网格不重复扣费", unavailable: "为按需项，本轮未调用，不影响核心排序", ignored: "未启用" },
  },
};

export type EvidenceConfidence = {
  level: "full" | "reduced";
  badge: string;
  tone: string;
  /** 优先使用 API 的 confidenceNote；否则按 dataStatus 生成 */
  note: string;
  noteFromApi: boolean;
  sources: Array<{ key: "poiEnrichment" | "weather" | "qianyu"; label: string; status: Freshness; text: string; ok: boolean }>;
};

export function describeEvidenceConfidence(input: {
  scoreConfidence: "full" | "reduced";
  dataStatus: { poiEnrichment: Freshness; weather: Freshness; qianyu: Freshness };
  confidenceNote?: string | null;
}): EvidenceConfidence {
  const level = input.scoreConfidence;
  const sources = (["poiEnrichment", "weather", "qianyu"] as const).map((key) => {
    const status = input.dataStatus[key];
    return { key, label: STATUS_TEXT[key].label, status, text: STATUS_TEXT[key].text[status], ok: status === "fresh" || status === "ignored" };
  });
  const apiNote = input.confidenceNote?.trim();
  const gaps = sources.filter((s) => !s.ok).map((s) => `${s.label}${s.text}`);
  const derived =
    (level === "full" ? "核心证据完整：" : "部分证据降级：") +
    "每人路线分钟均来自高德路线规划" +
    (gaps.length ? `；${gaps.join("；")}` : "；地点详情与天气均已取得") +
    (level === "reduced" && !gaps.length ? "；本轮结果按保守口径标注为降级" : "") +
    "。";
  return {
    level,
    badge: level === "full" ? "核心证据完整" : "部分证据降级",
    tone: level === "full" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800",
    note: apiNote || derived,
    noteFromApi: Boolean(apiNote),
    sources,
  };
}

/** 解释摘要的来源。证据清单由规则生成（后端即使用大模型润色摘要，也会用规则证据覆盖）。 */
export function explanationSource(explanation: {
  deterministic: boolean;
  evidenceDeterministic?: boolean;
  summarySource?: "rules" | "llm";
}) {
  const source = explanation.summarySource ?? (explanation.deterministic ? "rules" : "llm");
  const evidenceDeterministic = explanation.evidenceDeterministic ?? true;
  return {
    source,
    evidenceDeterministic,
    label: source === "rules" ? "文字摘要：规则模板生成" : "文字摘要：大模型据证据润色（不改任何数值）",
  };
}

/** 无解 / 数据不足时 API 顶层给出的原因与建议；空串、非字符串一律丢弃。 */
export function emptyResultGuidance(result: { summary?: unknown; suggestions?: unknown }) {
  const summary = typeof result.summary === "string" && result.summary.trim() ? result.summary.trim() : null;
  const suggestions = Array.isArray(result.suggestions)
    ? result.suggestions.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim())
    : [];
  return { summary, suggestions };
}

/* ------------------------------------------------ V5.1：千舆口径（严谨表述） */
// 与后端真实规则一一对应：apps/api/src/jobs.ts 官方等时圈只取快照前 3 位成员、单圈时长取 min(60, 本人上限)；
// apps/api/src/engine.ts profileVibrancy() = min(1, log10(max(10, 总设备数)) / 6)。

/** 官方等时圈每次最多为前几位成员绘制（后端 snapshot.members.slice(0, 3)）。 */
export const QIANYU_ISOCHRONE_MEMBER_LIMIT = 3;
/** 千舆单个等时圈的最长时长（分钟）；时间上限更长的成员按此值绘制。 */
export const QIANYU_ISOCHRONE_MAX_MINUTES = 60;

/**
 * 等时圈只覆盖部分成员时的坦诚说明；全员都在覆盖范围内时返回 null。
 * 例（8 人）：「官方等时圈展示前 3 位成员（3/8）的可达边界，作为空间参照；全部 8 位成员的准入与公平得分均按各自真实路网逐人核验。」
 */
export function isochroneSubsetNote(memberCount: number, limit = QIANYU_ISOCHRONE_MEMBER_LIMIT): string | null {
  if (!Number.isFinite(memberCount) || memberCount <= limit) return null;
  return `官方等时圈展示前 ${limit} 位成员（${limit}/${memberCount}）的可达边界，作为空间参照；全部 ${memberCount} 位成员的准入与公平得分均按各自真实路网逐人核验，不依赖等时圈。`;
}

/** 千舆单地点画像的口径说明：观测窗口内的到访规模，不是实时客流。 */
export const QIANYU_PROFILE_DEFINITION =
  "千舆按观测窗口汇总候选周边 500 米的到访设备规模，以及性别、年龄段和职业分布。它反映一段时间内的到访人群规模与结构，不是此刻的实时客流。";
/** 排序里活力值的公式，与引擎 profileVibrancy() 一致。 */
export const VIBRANCY_FORMULA = "活力值 = log10(到访设备数) ÷ 6（上限 1）";

/** 由到访设备数按引擎同一公式算出活力值；设备数缺失或非法时返回 null。 */
export function vibrancyFromDevices(devices: number | null | undefined): number | null {
  if (devices == null || !Number.isSafeInteger(devices) || devices < 0) return null;
  return Math.min(1, Math.log10(Math.max(10, devices)) / 6);
}

/** 到访设备数的展示：≥1 万写作「21.5 万台」，否则写作「8,642 台」。 */
export function formatDeviceCount(devices: number | null | undefined): string | null {
  if (devices == null || !Number.isFinite(devices) || devices <= 0) return null;
  return devices >= 10000 ? `${(devices / 10000).toFixed(1)} 万台` : `${Math.round(devices).toLocaleString("zh-CN")} 台`;
}

/* -------------------------------------------------- V5：表单温和提示与广场 */

/** 个人时间上限低于这个值时给温和提示（不拦截：近邻步行是合法场景）。 */
export const BUDGET_SOFT_MIN = 10;
export function budgetHint(minutes: number | null | undefined): string | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes >= BUDGET_SOFT_MIN) return null;
  return `时间上限不足 ${BUDGET_SOFT_MIN} 分钟，容易找不到可行的会合点，建议至少 15–30 分钟；近邻步行碰头可以保留。`;
}

export const SOLO_ROOM_HINT = "先创建房间获取邀请链接，好友加入满 2 人后即可发起公平计算（各自出发地只按 500 米网格保存）。";
export const GRID_PRIVACY_NOTE = "仅保留约 500 米网格中心点，不存精确门牌坐标";

/** 广场卡片的复刻次数：只显示真实计数，0 次写作「待首次复刻」。 */
export function plazaCloneLabel(count: number): string {
  return count > 0 ? `${count} 次复刻` : "待首次复刻";
}

/** 串联微行程汇总：步行衔接（真实步行路线分钟）与建议停留（按聚会时长规划的参数）。 */
export function itinerarySummary(stops: ReadonlyArray<{ order: number; walkFromPreviousMinutes: number; stayMinutes: number }>) {
  const walkMinutes = stops.filter((s) => s.order > 1).reduce((n, s) => n + s.walkFromPreviousMinutes, 0);
  const stayMinutes = stops.reduce((n, s) => n + s.stayMinutes, 0);
  return { stops: stops.length, walkMinutes, stayMinutes };
}

export const POPULAR_CITIES = [
  "北京市",
  "上海市",
  "杭州市",
  "成都市",
  "深圳市",
  "广州市",
  "武汉市",
  "南京市",
  "苏州市",
  "西安市",
] as const;
