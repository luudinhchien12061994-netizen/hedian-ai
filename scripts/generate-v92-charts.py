import json
import pathlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from matplotlib.patches import FancyBboxPatch
import numpy as np
import qrcode
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "charts"
OUT.mkdir(parents=True, exist_ok=True)

plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
plt.rcParams["axes.unicode_minus"] = False

EVAL = json.loads((ROOT / "apps" / "api" / "src" / "evaluation.json").read_text(encoding="utf-8"))
CARE = json.loads((ROOT / "apps" / "api" / "src" / "evaluation-care.json").read_text(encoding="utf-8"))

DARK_BG = "#071822"
CARD_BG = "#0D2430"
TEAL = "#0F766E"
TEAL_BRIGHT = "#14B8A6"
TEAL_LIGHT = "#5EEAD4"
SKY = "#0284C7"
AMBER = "#D97706"
ROSE = "#E11D48"
SLATE_900 = "#0F172A"
SLATE_700 = "#334155"
SLATE_500 = "#64748B"
SLATE_200 = "#E2E8F0"
OFF_WHITE = "#F8FAFC"


def build_chart_01():
    """3-panel Nature-style empirical evidence figure from frozen evaluation.json & evaluation-care.json."""
    fig = plt.figure(figsize=(16, 8.2), dpi=160, facecolor="#FFFFFF")
    fig.suptitle(
        "合点 AI V9.2 · 跨城实测三大空间公平发现（严格来自冻结路线样本 · 0 千舆扣费）",
        fontsize=17, fontweight="bold", color=SLATE_900, y=0.972,
    )
    fig.text(
        0.5, 0.916,
        "数据来源：evaluation:v1（五城 15 组 / 54 样本人次 / 707 次高德请求）与关怀评测（三城 6 组 / 204 次请求）· 所有反例与缺测均如实保留",
        ha="center", fontsize=10.5, color=SLATE_500,
    )

    gs = fig.add_gridspec(1, 3, left=0.055, right=0.975, top=0.84, bottom=0.14, wspace=0.28)

    # Panel (a): Five-city midpoint trap mean saving
    ax1 = fig.add_subplot(gs[0, 0])
    cities_order = ["成都市", "杭州市", "北京市", "深圳市", "上海市"]
    labels = ["成都", "杭州", "北京", "深圳*", "上海"]
    means = []
    for c in cities_order:
        vals = [
            g["midpoint"]["maxMinutes"] - g["top1"]["maxMinutes"]
            for g in EVAL["groups"]
            if g["city"] == c and g.get("top1") and g.get("midpoint")
        ]
        means.append(float(np.mean(vals)))
    y_pos = np.arange(len(labels))
    colors = [TEAL, TEAL_BRIGHT, "#0D9488", SKY, "#64748B"]
    bars = ax1.barh(y_pos, means, color=colors, height=0.58, edgecolor="none", zorder=3)
    ax1.invert_yaxis()
    overall_mean = EVAL["summary"]["meanMaxSaving"]
    overall_med = EVAL["summary"]["medianMaxSaving"]
    ax1.axvline(overall_mean, color=AMBER, linestyle="--", linewidth=1.8, zorder=4)
    ax1.text(overall_mean + 0.35, 4.35, f"五城均值 {overall_mean:.2f} 分\n中位 {overall_med:.2f} 分",
             fontsize=8.8, color="#B45309", fontweight="bold", va="bottom")
    for bar, val in zip(bars, means):
        ax1.text(val + 0.35, bar.get_y() + bar.get_height() / 2, f"+{val:.2f} 分",
                 va="center", fontsize=9.5, fontweight="bold", color=SLATE_900)
    ax1.set_yticks(y_pos)
    ax1.set_yticklabels(labels, fontsize=10.5, fontweight="bold", color=SLATE_700)
    ax1.set_xlim(0, 21.5)
    ax1.set_xlabel("最远成员比几何中点少花（分钟/组）", fontsize=9.5, color=SLATE_700)
    ax1.set_title("(a) 发现一：五城「中点陷阱」跨城差近 3 倍", fontsize=11.5, fontweight="bold", color=SLATE_900, pad=10)
    ax1.grid(axis="x", linestyle=":", color=SLATE_200, zorder=0)
    ax1.spines[["top", "right"]].set_visible(False)
    ax1.text(0.02, -0.17, "*注：14/15 组更短，中点 2 人超时→合点 0 人；深圳第 1 组反例（−9.48 分）已计入均值。",
             transform=ax1.transAxes, fontsize=8.3, color=SLATE_500)

    # Panel (b): Price of Fairness vs Min-Total
    ax2 = fig.add_subplot(gs[0, 1])
    pairs = EVAL["summary"]["minTotalPairs"]
    pof_vals = [
        -EVAL["summary"]["maxSavingMinutes"] / pairs,
        -EVAL["summary"]["spreadSavingMinutes"] / pairs,
        EVAL["summary"]["extraTotalMinutes"] / pairs,
    ]
    pof_labels = ["最远者变化\n（减负为负）", "快慢极差变化\n（压缩为负）", "全员总时代价\n（增量为正）"]
    pof_colors = [TEAL, SKY, AMBER]
    x_pos = np.arange(len(pof_labels))
    bars2 = ax2.bar(x_pos, pof_vals, color=pof_colors, width=0.52, zorder=3)
    ax2.axhline(0, color=SLATE_700, linewidth=1.1, zorder=4)
    for bar, val in zip(bars2, pof_vals):
        offset = 0.25 if val >= 0 else -0.45
        sign = "+" if val > 0 else ""
        ax2.text(bar.get_x() + bar.get_width() / 2, val + offset, f"{sign}{val:.2f} 分/组",
                 ha="center", va="bottom" if val >= 0 else "top", fontsize=9.8, fontweight="bold", color=SLATE_900)
    ax2.set_xticks(x_pos)
    ax2.set_xticklabels(pof_labels, fontsize=9.2, color=SLATE_700)
    ax2.set_ylim(-6.0, 5.2)
    ax2.set_ylabel("相对「全员合计最短」的组均差值（分钟）", fontsize=9.5, color=SLATE_700)
    ax2.set_title("(b) 发现二：公平代价 (Price of Fairness)", fontsize=11.5, fontweight="bold", color=SLATE_900, pad=10)
    ax2.grid(axis="y", linestyle=":", color=SLATE_200, zorder=0)
    ax2.spines[["top", "right"]].set_visible(False)
    ax2.text(0.02, -0.17, "合点用 +3.72 分全组代价换取最远 −1.88 分、极差 −4.54 分，不替绕路者慷慨。",
             transform=ax2.transAxes, fontsize=8.3, color=SLATE_500)

    # Panel (c): Three-city Elder Care exit-walking comparison
    ax3 = fig.add_subplot(gs[0, 2])
    paired = [g for g in CARE["groups"] if g.get("withCare") and g.get("withoutCare")]
    care_labels = [
        g["city"].replace("市", "") + "第" + g["id"].split("-")[-1] + "组"
        for g in paired
    ]
    wo_vals = [g["withoutCare"]["elderCandidateSideWalkingMinutes"] for g in paired]
    wi_vals = [g["withCare"]["elderCandidateSideWalkingMinutes"] for g in paired]
    y3 = np.arange(len(care_labels))
    h = 0.34
    ax3.barh(y3 - h / 2, wo_vals, height=h, color="#94A3B8", label="普通排序", zorder=3)
    ax3.barh(y3 + h / 2, wi_vals, height=h, color=TEAL, label="开启长辈关怀", zorder=3)
    ax3.invert_yaxis()
    ax3.axvline(8.0, color=ROSE, linestyle="--", linewidth=1.6, zorder=4)
    ax3.text(8.25, 3.35, "8 分钟硬上限", fontsize=8.5, color=ROSE, fontweight="bold")
    for idx, (wo, wi) in enumerate(zip(wo_vals, wi_vals)):
        ax3.text(wo + 0.25, idx - h / 2, f"{wo:.1f}", va="center", fontsize=8.5, color=SLATE_700)
        ax3.text(wi + 0.25, idx + h / 2, f"{wi:.1f}", va="center", fontsize=8.8, fontweight="bold", color=TEAL)
    ax3.set_yticks(y3)
    ax3.set_yticklabels(care_labels, fontsize=10, fontweight="bold", color=SLATE_700)
    ax3.set_xlim(0, 17.5)
    ax3.set_xlabel("长辈公交出站步行时间（分钟）", fontsize=9.5, color=SLATE_700)
    ax3.set_title("(c) 发现三：零额外 API 的适老步行杠杆", fontsize=11.5, fontweight="bold", color=SLATE_900, pad=10)
    ax3.legend(loc="lower right", frameon=True, facecolor="white", edgecolor=SLATE_200, fontsize=8.5)
    ax3.grid(axis="x", linestyle=":", color=SLATE_200, zorder=0)
    ax3.spines[["top", "right"]].set_visible(False)
    ax3.text(0.02, -0.17, "4 组配对均省 4.86 分（上海1组 15.0→1.8分）；另北京1组无解、杭州2组缺测均不填零。",
             transform=ax3.transAxes, fontsize=8.3, color=SLATE_500)

    fig.savefig(OUT / "chart-01-eval-fairness.png", dpi=160)
    plt.close(fig)


def draw_box(ax, x, y, w, h, title, lines, bg, border, title_color="#0F172A", body_color="#334155"):
    box = FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.012,rounding_size=0.02",
                         facecolor=bg, edgecolor=border, linewidth=1.8)
    ax.add_patch(box)
    ax.text(x + 0.016, y + h - 0.028, title, fontsize=11.5, fontweight="bold", color=title_color, va="top")
    body = "\n".join(lines)
    ax.text(x + 0.016, y + h - 0.068, body, fontsize=9.2, color=body_color, va="top", linespacing=1.42)


def build_chart_02():
    """Executive 4-layer Monorepo x Amap Full-Stack Architecture & AI/Deterministic Boundary."""
    fig, ax = plt.subplots(figsize=(16, 8.8), dpi=160, facecolor="#FFFFFF")
    fig.subplots_adjust(left=0.015, right=0.985, top=0.985, bottom=0.015)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")

    ax.text(0.5, 0.978, "合点 AI V9.2 · 四层架构与高德全栈能力调用闭环",
            ha="center", va="top", fontsize=18.5, fontweight="bold", color=SLATE_900)
    ax.text(0.5, 0.930, "严守工程边界：大模型仅做自然语言语义解析与说明，路线核算、硬约束排除、帕累托排序与本人许可 100% 由确定性程序执行",
            ha="center", va="top", fontsize=10.5, color=SLATE_500)

    # Row 1: Client & Entry
    draw_box(ax, 0.03, 0.71, 0.45, 0.165,
             "① 交互层 apps/web（React 19 + Vite + 高德 JS API 2.0 3D WebGL）",
             [
                 "• 电脑房主 + 手机微信独立成员实时 SSE 同步协商（支持 360px–1440px）",
                 "• 3D 沙盘、公平前沿二维图、时间 AA 账单、可复算公式对账、匿名 PDF 报告",
                 "• /_AMapService 服务端安全代理；定案后 URI 深链唤起高德导航与打车",
             ], "#ECFEFF", "#0F766E", "#0F766E", SLATE_700)

    draw_box(ax, 0.52, 0.71, 0.45, 0.165,
             "② 外部生态层：自建标准 MCP Server + Skill（JSON-RPC 2.0）",
             [
                 "• 在线自发现 GET /api/v1/mcp/tools + 网页零积分试跑台（Playground）",
                 "• draft_meetup（同城草稿） · compare_routes（绕行排除 + 帕累托前沿）",
                 "• find_fair_meeting_point（本地 stdio 接入真实查路，不替成员代签）",
             ], "#EEF2FF", "#4F46E5", "#3730A3", SLATE_700)

    # Row 2: Orchestration & AI vs Deterministic Split
    draw_box(ax, 0.03, 0.42, 0.30, 0.24,
             "③-A AI 语义与找店辅助（严格受限边界）",
             [
                 "• 自然语言组局解析（25 条离线回归）",
                 "• 失败/超时自动无损降级为规则引擎",
                 "• 「AI 找店」复合词拆分 + 调高德官方 MCP",
                 "  maps_around_search / maps_search_detail",
                 "• [红线] 不参与打分 · 不编造路线或门店 POI",
                 "• [红线] 绝不能替独立成员点击接受或同意",
             ], "#FFFBEB", "#D97706", "#B45309", SLATE_700)

    draw_box(ax, 0.35, 0.42, 0.32, 0.24,
             "③-B 确定性空间公平引擎 packages/spatial-core",
             [
                 "• 500m 网格中心持久化 + 种子多核采样",
                 "• 第 1 层硬约束：可达 / 个人与绕行上限 / 关怀",
                 "• 第 2 层帕累托前沿：剔除全面被支配候选",
                 "• 第 3 层加权公式 J(c)：0.40 tMax + 0.20 Var",
                 "  + 0.10 Range + 0.10 Mean + 可比天气/活力/偏好",
                 "• 前后端同口径 100% 确定性复算对账",
             ], "#F0FDFA", "#0D9488", "#0F766E", SLATE_700)

    draw_box(ax, 0.69, 0.42, 0.28, 0.24,
             "③-C 多人协商状态机与存储 apps/api",
             [
                 "• Fastify + SQLite WAL + 原子建房事务",
                 "• 15 分钟一次性席位邀请 + 401 会话隔离",
                 "• 许可绑定（任务 / 候选 / 约定版本 / 成员）",
                 "• 拒绝锁死定案；改约/改乘重算旧许可作废",
                 "• 三态防刷积分账本（预占/消耗/释放）",
                 "• 5 QPS 限流 + 单飞合并 + 分类 TTL 缓存",
             ], "#F8FAFC", "#475569", SLATE_900, SLATE_700)

    # Row 3: Amap Platform Capabilities
    draw_box(ax, 0.03, 0.10, 0.46, 0.24,
             "④-A 高德 Web 服务 12 项核心能力（主选址与逐人路线证据）",
             [
                 "• 地点解析：inputtips 提示 / geocode 地理编码 / regeo 逆地理 / 分店精准检索",
                 "• 空间检索：place/text 关键词限城搜 / place/around 周边搜（单任务 ≤3 次）",
                 "• 4 方式真路网：distance 矩阵 + driving / transit(15分桶) / bicycling / walking",
                 "• 户外环境：weatherInfo 目标时段预报（≤1 次/任务，缺测整组权重归零）",
                 "• 限流保护：单任务常规 LBS ≤64 次，失败不填零、缓存与实调分开审计",
             ], "#0B2532", "#14B8A6", "#5EEAD4", "#E2E8F0")

    draw_box(ax, 0.51, 0.10, 0.46, 0.24,
             "④-B 高德千舆 3 项增强 + 高德官方 MCP（按需增强 · 0 积分主流程）",
             [
                 "• 千舆真等时圈 task/submit/isochrone：剔除水域可达交叠区（30 天缓存）",
                 "• 千舆到访人群规模 traffic-profile：500m 观测窗口设备规模（非实时客流）",
                 "• 千舆官方专属地图 lbs/personal-map：多站点行程二维码一键扫码唤端",
                 "• 高德官方 MCP：initialize/tools/list 启动探活 + around/detail 实调核验",
                 "• 配额护栏：主流程支持 0 积分硬上限；千舆增强仅在组内齐备时动态计权",
             ], "#0B2532", "#38BDF8", "#7DD3FC", "#E2E8F0")

    # Arrows connecting layers
    arrow_kw = dict(arrowstyle="-|>", color="#0F766E", lw=2.0, mutation_scale=15)
    for (x1, y1, x2, y2) in [
        (0.20, 0.72, 0.20, 0.665),
        (0.42, 0.72, 0.48, 0.665),
        (0.75, 0.72, 0.75, 0.665),
        (0.18, 0.42, 0.22, 0.345),
        (0.50, 0.42, 0.40, 0.345),
        (0.56, 0.42, 0.68, 0.345),
        (0.83, 0.42, 0.80, 0.345),
    ]:
        ax.annotate("", xy=(x2, y2), xytext=(x1, y1), arrowprops=arrow_kw)

    ax.text(0.5, 0.04, "共享契约层 packages/contracts（Zod 全链路校验，统一原店对比、绕行约定与逐人超限口径）· 全量自动化测试 200+ 项覆盖",
            ha="center", va="center", fontsize=9.8, fontweight="bold", color=TEAL,
            bbox=dict(boxstyle="round,pad=0.45", facecolor="#F0FDFA", edgecolor="#14B8A6", lw=1.2))

    fig.savefig(OUT / "chart-02-architecture.png", dpi=160)
    plt.close(fig)


def build_chart_03():
    """End-to-End Privacy Data-Flow & Permission Boundary Diagram."""
    fig, ax = plt.subplots(figsize=(16, 6.8), dpi=160, facecolor="#FFFFFF")
    fig.subplots_adjust(left=0.015, right=0.985, top=0.98, bottom=0.02)
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")

    ax.text(0.5, 0.955, "合点 AI V9.2 · 端到端隐私数据流与权限隔离边界",
            ha="center", va="top", fontsize=18, fontweight="bold", color=SLATE_900)
    ax.text(0.5, 0.892, "坦诚声明边界：500 米网格持久化可显著降低精确位置暴露，但不承诺结合外部背景信息时达到绝对匿名",
            ha="center", va="top", fontsize=10.5, color=SLATE_500)

    steps = [
        ("1. 用户输入", ["• 建议仅填昵称与公共站点", "• 提示省略电话与门牌号", "• 减少源头敏感信息采集"], "#F0FDFA", "#0F766E"),
        ("2. 临时解析", ["• 可选 LLM 提取结构草稿", "• 高德 geocode 坐标解析", "• 原文不入长期明文坐标库"], "#FFFBEB", "#D97706"),
        ("3. 500m 网格化", ["• 坐标收敛至约 500m 网格", "• 中心点截断至 5 位小数", "• 多候选共用同一粗化起点"], "#ECFEFF", "#0284C7"),
        ("4. 存储与隔离", ["• SQLite WAL 仅存网格点", "• 房间会话 Cookie 严格鉴权", "• 跨设备直访链接返回 401"], "#EEF2FF", "#4F46E5"),
        ("5. 脱敏输出", ["• 队友按权限见区级或隐藏", "• 团队报告与广场不含起点", "• 海报与二维码零门牌信息"], "#F0FDF4", "#15803D"),
    ]
    w = 0.162
    gap = 0.032
    start_x = 0.032
    for i, (title, lines, bg, border) in enumerate(steps):
        x = start_x + i * (w + gap)
        draw_box(ax, x, 0.45, w, 0.34, title, lines, bg, border, border, SLATE_700)
        if i < len(steps) - 1:
            ax.annotate("", xy=(x + w + gap - 0.005, 0.62), xytext=(x + w + 0.005, 0.62),
                        arrowprops=dict(arrowstyle="-|>", color=SLATE_700, lw=2.4, mutation_scale=16))

    guards = [
        ("席位邀请与防冒签护栏", [
            "• 专属邀请最长 15 分钟且一次性有效，已领取即失效",
            "• 房主无法绕过独立成员拒绝或待回复状态强制定案",
        ]),
        ("服务端密钥零下发", [
            "• 高德服务端 Key、千舆 Key 与安全码均留在服务端代理",
            "• 日志、API 响应与源码发布包均通过零密钥正则扫描",
        ]),
        ("缓存 TTL 与观测日期边界", [
            "• 路线 / 天气 / 千舆按 30分 · 2h · 24h · 7天 · 30天分层缓存",
            "• 千舆 500m 规模固定标注观测日期，绝不冒充实时客流",
        ]),
    ]
    for i, (gt, glines) in enumerate(guards):
        gx = 0.032 + i * 0.318
        draw_box(ax, gx, 0.09, 0.30, 0.25, gt, glines, "#0B2532", "#14B8A6", "#5EEAD4", "#E2E8F0")

    fig.savefig(OUT / "chart-03-privacy-flow.png", dpi=160)
    plt.close(fig)


def build_chart_04():
    """Wuhan T03 Real Cross-District Dinner Negotiation & Consent Ledger Chart."""
    fig = plt.figure(figsize=(16, 7.8), dpi=160, facecolor="#FFFFFF")
    fig.suptitle(
        "武汉跨区真人聚餐（T03 · 2026-12-24）换店博弈与本人许可逐人对账",
        fontsize=17.5, fontweight="bold", color=SLATE_900, y=0.968,
    )
    fig.text(
        0.5, 0.912,
        "原提议：龙记鲜切牛肉火锅  →  定案：刘胖子家常菜(汤逊湖店)  ｜  10 分 33 秒定案（确认 2.01 秒）· 5 人自报全部实际到店",
        ha="center", fontsize=10.5, color=SLATE_500,
    )

    gs = fig.add_gridspec(1, 2, width_ratios=[1.45, 1.05], left=0.165, right=0.965, top=0.835, bottom=0.13, wspace=0.18)

    ax = fig.add_subplot(gs[0, 0])
    seats = [
        "独立 01\n（需许可 · 本人已接受）",
        "独立 02\n（需许可 · 本人已接受）",
        "房主 03\n（不计入独立许可）",
        "独立 04\n（缩短 · 无需许可）",
        "独立 05\n（原最远 · 无需许可）",
    ]
    orig_m = [23 + 50/60, 30 + 7/60, 23 + 50/60, 41 + 41/60, 57 + 10/60]
    new_m = [52 + 8/60, 49 + 52/60, 52 + 8/60, 25 + 30/60, 36 + 42/60]
    deltas = ["+28:18", "+19:45", "+28:18", "−16:11", "−20:28"]

    y = np.arange(len(seats))
    h = 0.34
    ax.barh(y - h/2, orig_m, height=h, color="#94A3B8", label="原提议（龙记火锅）", zorder=3)
    new_colors = [AMBER, AMBER, "#64748B", TEAL, TEAL]
    ax.barh(y + h/2, new_m, height=h, color=new_colors, label="定案新店（刘胖子家常菜）", zorder=3)
    ax.invert_yaxis()

    for i, (om, nm, dt) in enumerate(zip(orig_m, new_m, deltas)):
        col = "#B45309" if dt.startswith("+") else TEAL
        ax.text(max(om, nm) + 1.0, i, f"{dt}", va="center", fontsize=10.5, fontweight="bold", color=col)

    ax.set_yticks(y)
    ax.set_yticklabels(seats, fontsize=10, fontweight="bold", color=SLATE_900)
    ax.set_xlim(0, 68)
    ax.set_xlabel("高德路线估算时长（分钟，非实际出行轨迹）", fontsize=9.8, color=SLATE_700)
    ax.legend(loc="lower right", frameon=True, facecolor="white", edgecolor=SLATE_200, fontsize=9)
    ax.grid(axis="x", linestyle=":", color=SLATE_200, zorder=0)
    ax.spines[["top", "right"]].set_visible(False)

    # Right side KPI summary cards
    axr = fig.add_subplot(gs[0, 1])
    axr.set_xlim(0, 1)
    axr.set_ylim(0, 1)
    axr.axis("off")

    cards = [
        ("最远成员缩短", "−5 分 02 秒", "57:10 → 52:08（最远席位由 05 换为 01/03）", "#F0FDFA", TEAL, TEAL),
        ("全员合计增加", "+39 分 42 秒", "176:38 → 216:20（证明照顾最远者确有全组代价）", "#FFFBEB", AMBER, "#B45309"),
        ("本人独立许可", "2 / 2 自主接受", "独立 01 (+28:18) 与 02 (+19:45) 均本人点击接受，拒绝 0", "#ECFEFF", SKY, "#0369A1"),
        ("真实反馈与边界", "5 / 5 自报到店", "原话：“都很方便，很清晰地照顾每个人的感受”\n边界：自报到店≠导航点击/核销；当前商业收入为 0", "#0B2532", TEAL_BRIGHT, TEAL_LIGHT),
    ]
    for idx, (ct, big, sub, bg, bd, big_c) in enumerate(cards):
        y0 = 0.77 - idx * 0.245
        box = FancyBboxPatch((0.02, y0), 0.96, 0.215, boxstyle="round,pad=0.015,rounding_size=0.03",
                             facecolor=bg, edgecolor=bd, linewidth=1.8)
        axr.add_patch(box)
        is_dark = (idx == 3)
        axr.text(0.06, y0 + 0.175, ct, fontsize=9.5, fontweight="bold", color="#94A3B8" if is_dark else SLATE_500, va="top")
        axr.text(0.06, y0 + 0.125, big, fontsize=16, fontweight="bold", color=big_c, va="top")
        axr.text(0.06, y0 + 0.055, sub, fontsize=8.6, color="#E2E8F0" if is_dark else SLATE_700, va="top", linespacing=1.3)

    fig.savefig(OUT / "chart-04-t03-negotiation.png", dpi=160)
    plt.close(fig)


def build_video_cards():
    """Build 1280x800 crisp dark-teal visual-hammer slides (opening hook & closing QR card) for video."""
    W, H = 1280, 800

    def font(size, bold=False):
        for p in ([r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\simhei.ttf"] if bold else [r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf"]):
            if pathlib.Path(p).exists():
                return ImageFont.truetype(p, size)
        return ImageFont.load_default()

    def base_canvas():
        im = Image.new("RGB", (W, H), (7, 24, 34))
        d = ImageDraw.Draw(im)
        for y in range(H):
            r = int(7 + (14 - 7) * y / H)
            g = int(24 + (48 - 24) * y / H)
            b = int(34 + (58 - 34) * y / H)
            d.line([(0, y), (W, y)], fill=(r, g, b))
        for x in range(0, W, 64):
            d.line([(x, 0), (x, H)], fill=(14, 42, 54), width=1)
        for y in range(0, H, 64):
            d.line([(0, y), (W, y)], fill=(14, 42, 54), width=1)
        return im, d

    # 1. Opening 10s Visual-Hammer Hook Card
    im, d = base_canvas()
    d.rounded_rectangle([72, 62, 620, 110], radius=24, fill=(13, 74, 78), outline=(94, 234, 212), width=2)
    d.text((96, 72), "2026 高德空间智能开发者大赛 · 探图者计划（形式 B）", font=font(20, True), fill=(153, 246, 228))

    d.text((72, 146), "合点 AI V9.2", font=font(40, True), fill=(94, 234, 212))
    d.text((72, 206), "不替最远的人沉默，也不替绕路的人慷慨。", font=font(50, True), fill=(255, 255, 255))
    d.text((72, 282), "当多人还没定去哪：用高德真实路网算清换店代价，让真正多走的人亲自点头。", font=font(23, False), fill=(203, 213, 225))

    kpis = [
        ("14 / 15 组", "比几何中点更短", "五城固定实测均省 10.92 分\n中点 2 人超时 → 合点 0 人", (94, 234, 212)),
        ("−5:02 vs +39:42", "武汉真人实测冲突", "2 位绕路独立成员本人按下接受\n10 分 33 秒定案 · 5 人自报全到", (251, 191, 36)),
        ("100% 可复算", "高德全栈实时协同", "Web 12 项 + 官方 MCP + 千舆\n+ 3D WebGL + 自建 MCP Server", (56, 189, 248)),
    ]
    for i, (big, title, sub, col) in enumerate(kpis):
        x0 = 72 + i * 384
        d.rounded_rectangle([x0, 368, x0 + 360, 622], radius=22, fill=(11, 34, 46), outline=col, width=3)
        d.rectangle([x0 + 24, 368, x0 + 336, 376], fill=col)
        d.text((x0 + 28, 404), big, font=font(38, True), fill=col)
        d.text((x0 + 28, 466), title, font=font(22, True), fill=(255, 255, 255))
        d.text((x0 + 28, 512), sub, font=font(17, False), fill=(203, 213, 225), spacing=8)

    d.text((72, 682), "公网活站即时可验：https://47.110.60.37    |    200+ 项自动化测试全绿    |    零虚构 · 当前收入为 0",
           font=font(19, False), fill=(148, 163, 184))
    im.save(OUT / "card-opening-hook.png", optimize=True)

    # 2. Closing 5s QR Code & Live Verification Card
    im2, d2 = base_canvas()
    d2.rounded_rectangle([72, 70, 480, 116], radius=22, fill=(13, 74, 78), outline=(94, 234, 212), width=2)
    d2.text((96, 80), "公网实时在线 · 欢迎评委扫码亲自体验", font=font(20, True), fill=(153, 246, 228))

    d2.text((72, 152), "合点 AI V9.2", font=font(48, True), fill=(255, 255, 255))
    d2.text((72, 222), "不替最远的人沉默，也不替绕路的人慷慨。", font=font(34, True), fill=(94, 234, 212))

    # Decision chain pills
    chain = ["输入需求", "高德逐人路线", "绕行上限协商", "本人独立许可", "导航交回高德"]
    cx = 72
    for idx, label in enumerate(chain):
        bw = 148 if idx > 0 else 112
        d2.rounded_rectangle([cx, 304, cx + bw, 352], radius=12, fill=(15, 58, 68), outline=(45, 212, 191), width=2)
        d2.text((cx + 14, 316), label, font=font(18, True), fill=(240, 253, 250))
        cx += bw + 18

    bullets = [
        "• 公网体验入口：https://47.110.60.37（免登录即刻建局与微信双屏协商）",
        "• 真实落地证据：武汉 2 场线下聚餐 11 人次参与、自报 10 人实际到店",
        "• 完整技术实证：四层 Monorepo · 200+ 项自动化测试 · 100% 确定性复算",
        "• 严格诚实边界：当前商业收入为 0 · 排序与赞助物理隔离 · 零虚构数据",
    ]
    for i, b in enumerate(bullets):
        d2.text((72, 404 + i * 54), b, font=font(21, False), fill=(226, 232, 240))

    # Scannable QR Code for https://47.110.60.37
    qr = qrcode.QRCode(version=2, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=9, border=2)
    qr.add_data("https://47.110.60.37")
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="#071822", back_color="#FFFFFF").convert("RGB").resize((260, 260), Image.NEAREST)
    d2.rounded_rectangle([920, 185, 1212, 540], radius=24, fill=(255, 255, 255), outline=(94, 234, 212), width=4)
    im2.paste(qr_img, (936, 205))
    d2.text((956, 480), "微信扫码体验公网活站", font=font(19, True), fill=(15, 23, 42))
    d2.text((974, 508), "https://47.110.60.37", font=font(16, False), fill=(15, 118, 110))

    d2.text((72, 686), "感谢各位评委审阅！", font=font(26, True), fill=(94, 234, 212))
    im2.save(OUT / "card-closing-qr.png", optimize=True)


if __name__ == "__main__":
    build_chart_01()
    build_chart_02()
    build_chart_03()
    build_chart_04()
    build_video_cards()
    for p in sorted(OUT.glob("*.png")):
        print(f"GENERATED {p.name}: {p.stat().st_size / 1024:.1f} KB")
