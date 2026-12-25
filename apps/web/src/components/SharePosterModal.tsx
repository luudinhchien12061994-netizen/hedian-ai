import { useEffect, useState } from "react";
import { Check, Copy, Download, Sparkles } from "lucide-react";
import type { Hub, Member, Mode, PersonalMap, Profile } from "@hedian/contracts";
import { BRAND } from "../content/story";
import {
  CATEGORY_LABELS,
  MEMBER_PALETTE,
  TRAVEL_MODE_META,
} from "../lib/constants";
import {
  getLatestBaselineForHub,
  useBaseline,
} from "../features/spatial/BaselineCard";
import { ToolDialog } from "./WorkspaceTools";

interface Props {
  roomTitle: string;
  mode: Mode;
  hub: Hub;
  members: Member[];
  profile: Profile | null;
  personalMap: PersonalMap | null;
  qrDataUrl: string | null;
  jobId?: string;
  version?: number;
  onClose: () => void;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawDashedDivider(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color = "#CBD5E1",
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

export function SharePosterModal({
  roomTitle,
  mode,
  hub,
  members,
  qrDataUrl,
  jobId,
  version,
  onClose,
}: Props) {
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [copiedImg, setCopiedImg] = useState(false);
  const [copyNote, setCopyNote] = useState<string | null>(null);

  const fetchedBaseline = useBaseline(jobId, version);
  const baseline = fetchedBaseline ?? getLatestBaselineForHub(hub.candidateId, jobId, version);

  const savedVsMidpoint = (() => {
    if (!baseline || baseline.timeComparable === false) return null;
    if (baseline.midpoint.maxRawMinutes == null) return null;
    const diff = Math.round(baseline.midpoint.maxRawMinutes) - Math.round(hub.maxRawMinutes);
    return diff >= 1 ? diff : null;
  })();

  useEffect(() => {
    let cancelled = false;
    async function renderPoster() {
      const width = 750;
      const rows = hub.members;
      const rowH = 56;
      const cardPadX = 44;
      const cardW = width - cardPadX * 2;
      const qrBlockH = qrDataUrl ? 148 : 0;
      const height = 220 + 68 + rows.length * rowH + 260 + qrBlockH + 88;

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // 1. Deep Teal-Slate Canvas Frame
      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, "#07151C");
      bg.addColorStop(0.5, "#0B222A");
      bg.addColorStop(1, "#08171F");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle atmospheric accent glow
      const glow = ctx.createRadialGradient(width * 0.85, 90, 20, width * 0.85, 90, 320);
      glow.addColorStop(0, "rgba(45, 212, 191, 0.22)");
      glow.addColorStop(1, "rgba(45, 212, 191, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, 380);

      // 2. Receipt Card Paper Surface
      const paperTop = 36;
      const paperBottom = height - 40;
      const paperH = paperBottom - paperTop;

      roundRectPath(ctx, cardPadX, paperTop, cardW, paperH, 24);
      ctx.fillStyle = "#FAFBF9";
      ctx.fill();
      ctx.strokeStyle = "rgba(94, 234, 212, 0.35)";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Top teal accent strip inside receipt
      ctx.save();
      roundRectPath(ctx, cardPadX, paperTop, cardW, paperH, 24);
      ctx.clip();
      ctx.fillStyle = "#0D9488";
      ctx.fillRect(cardPadX, paperTop, cardW, 10);
      ctx.restore();

      const innerLeft = cardPadX + 34;
      const innerRight = width - cardPadX - 34;
      const innerW = innerRight - innerLeft;

      // 3. Receipt Header: 时间 AA 账单
      let y = paperTop + 56;
      ctx.fillStyle = "#0F766E";
      ctx.font = "700 16px 'PingFang SC','Microsoft YaHei',sans-serif";
      ctx.fillText(`${BRAND.name}  ·  ${mode === "heju" ? "合聚多人组局" : "合栖通勤 AA"}`, innerLeft, y);

      // Member count pill on right
      const countText = `共 ${rows.length} 人实算`;
      roundRectPath(ctx, innerRight - 116, y - 22, 116, 30, 15);
      ctx.fillStyle = "#CCFBF1";
      ctx.fill();
      ctx.fillStyle = "#115E59";
      ctx.font = "700 14px 'PingFang SC','Microsoft YaHei',sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(countText, innerRight - 58, y - 2);
      ctx.textAlign = "left";

      y += 50;
      ctx.fillStyle = "#0F172A";
      ctx.font = "900 40px 'PingFang SC','Microsoft YaHei',sans-serif";
      ctx.fillText("时间 AA 账单", innerLeft, y);

      y += 32;
      ctx.fillStyle = "#475569";
      ctx.font = "600 17px 'PingFang SC','Microsoft YaHei',sans-serif";
      const safeTitle = roomTitle.length > 26 ? `${roomTitle.slice(0, 26)}…` : roomTitle;
      ctx.fillText(safeTitle, innerLeft, y);

      y += 26;
      drawDashedDivider(ctx, innerLeft, innerRight, y);

      // 4. Table Column Headers
      y += 30;
      ctx.fillStyle = "#64748B";
      ctx.font = "600 13px 'PingFang SC','Microsoft YaHei',sans-serif";
      ctx.fillText("成员 · 交通方式", innerLeft, y);
      ctx.textAlign = "right";
      ctx.fillText("实算分钟 · 占本人上限", innerRight, y);
      ctx.textAlign = "left";

      y += 18;

      // 5. Member Bill Rows (Name · Mode · Minutes · % of own cap)
      const maxMin = Math.max(1, ...rows.map((l) => l.rawMinutes));
      rows.forEach((leg, idx) => {
        const mem = members.find((m) => m.memberId === leg.memberId);
        const color = MEMBER_PALETTE[idx % MEMBER_PALETTE.length];
        const isFarthest = Math.abs(leg.rawMinutes - maxMin) < 0.05 && rows.length > 1;
        const rowY = y + idx * rowH;

        roundRectPath(ctx, innerLeft, rowY, innerW, 46, 12);
        ctx.fillStyle = isFarthest ? "#F0FDFA" : "#F1F5F9";
        ctx.fill();
        if (isFarthest) {
          ctx.strokeStyle = "#5EEAD4";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // Color dot
        ctx.beginPath();
        ctx.arc(innerLeft + 18, rowY + 23, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        // Name + Mode
        const rawName = (mem?.displayName ?? `成员 ${idx + 1}`).slice(0, 7);
        const modeShort = TRAVEL_MODE_META[leg.route.mode]?.short ?? leg.route.mode;
        ctx.fillStyle = "#0F172A";
        ctx.font = "700 16px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText(rawName, innerLeft + 34, rowY + 29);

        const nameW = ctx.measureText(rawName).width;
        ctx.fillStyle = "#64748B";
        ctx.font = "500 14px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText(`· ${modeShort}`, innerLeft + 42 + nameW, rowY + 29);

        if (isFarthest) {
          const modeW = ctx.measureText(`· ${modeShort}`).width;
          const badgeX = innerLeft + 52 + nameW + modeW;
          if (badgeX < innerRight - 220) {
            roundRectPath(ctx, badgeX, rowY + 12, 46, 22, 6);
            ctx.fillStyle = "#0D9488";
            ctx.fill();
            ctx.fillStyle = "#FFFFFF";
            ctx.font = "700 11px 'PingFang SC','Microsoft YaHei',sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("最远", badgeX + 23, rowY + 27);
            ctx.textAlign = "left";
          }
        }

        // Minutes + Ratio of personal limit (strictly real numbers)
        const minText = `${Math.round(leg.rawMinutes)} 分钟`;
        const ratioText =
          mem?.maxMinutes && mem.maxMinutes > 0
            ? `占上限 ${Math.round((leg.rawMinutes / mem.maxMinutes) * 100)}%`
            : `占预算 ${Math.round(leg.normalizedBurden * 100)}%`;

        ctx.textAlign = "right";
        ctx.fillStyle = "#475569";
        ctx.font = "600 14px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText(ratioText, innerRight - 14, rowY + 28);

        const ratioW = ctx.measureText(ratioText).width;
        ctx.fillStyle = isFarthest ? "#0F766E" : "#0F172A";
        ctx.font = "800 17px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText(`${minText} ·`, innerRight - 22 - ratioW, rowY + 29);
        ctx.textAlign = "left";
      });

      y += rows.length * rowH + 18;
      drawDashedDivider(ctx, innerLeft, innerRight, y);

      // 6. Receipt Bottom Summary: Venue + Farthest Minutes + Saving vs Midpoint (only when verified)
      y += 22;
      roundRectPath(ctx, innerLeft, y, innerW, 148, 18);
      ctx.fillStyle = "#0A1B24";
      ctx.fill();

      ctx.fillStyle = "#5EEAD4";
      ctx.font = "700 13px 'PingFang SC','Microsoft YaHei',sans-serif";
      const metaTag = [
        `推荐地点 · TOP ${hub.rank}`,
        CATEGORY_LABELS[hub.center.category ?? "other"] ?? "公共空间",
        ...(hub.center.businessArea ? [hub.center.businessArea] : []),
      ].join(" · ");
      ctx.fillText(metaTag, innerLeft + 22, y + 30);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "800 28px 'PingFang SC','Microsoft YaHei',sans-serif";
      const venueName =
        hub.center.name.length > 18 ? `${hub.center.name.slice(0, 18)}…` : hub.center.name;
      ctx.fillText(venueName, innerLeft + 22, y + 72);

      // Metric pills inside summary box
      const pillY = y + 92;
      const summaryItems: { label: string; value: string; accent: string }[] = [
        { label: "最远的人", value: `${Math.round(hub.maxRawMinutes)} 分钟`, accent: "#5EEAD4" },
        { label: "快慢相差", value: `${Math.round(hub.rawRangeMinutes)} 分钟`, accent: "#FDE68A" },
      ];
      if (savedVsMidpoint != null) {
        summaryItems.push({
          label: "比直线中点少",
          value: `${savedVsMidpoint} 分钟`,
          accent: "#6EE7B7",
        });
      }

      const gap = 12;
      const tileW = (innerW - 44 - gap * (summaryItems.length - 1)) / summaryItems.length;
      summaryItems.forEach((it, i) => {
        const tx = innerLeft + 22 + i * (tileW + gap);
        roundRectPath(ctx, tx, pillY, tileW, 42, 10);
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fill();
        ctx.fillStyle = "#94A3B8";
        ctx.font = "500 12px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText(it.label, tx + 12, pillY + 17);
        ctx.fillStyle = it.accent;
        ctx.font = "800 16px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText(it.value, tx + 12, pillY + 35);
      });

      y += 168;

      // 7. Optional Amap Personal Map QR Code
      if (qrDataUrl) {
        roundRectPath(ctx, innerLeft, y, innerW, 128, 16);
        ctx.fillStyle = "#F1F5F9";
        ctx.fill();

        try {
          const qrImg = await loadImage(qrDataUrl);
          roundRectPath(ctx, innerLeft + 14, y + 14, 100, 100, 10);
          ctx.fillStyle = "#FFFFFF";
          ctx.fill();
          ctx.drawImage(qrImg, innerLeft + 18, y + 18, 92, 92);
        } catch {
          // Graceful fallback if QR fails
        }

        ctx.fillStyle = "#0F172A";
        ctx.font = "700 18px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText("高德地图扫码 · 直达专属赴约地图", innerLeft + 132, y + 50);
        ctx.fillStyle = "#475569";
        ctx.font = "500 14px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText("成员出发地仅精确到 500 米网格 · 不含个人住址", innerLeft + 132, y + 80);
        ctx.fillStyle = "#0F766E";
        ctx.font = "600 13px 'PingFang SC','Microsoft YaHei',sans-serif";
        ctx.fillText("由高德真实路网逐人实算生成", innerLeft + 132, y + 106);

        y += 148;
      }

      // 8. Brand Motto Footer
      drawDashedDivider(ctx, innerLeft, innerRight, y);
      y += 38;
      ctx.textAlign = "center";
      ctx.fillStyle = "#0F172A";
      ctx.font = "800 18px 'PingFang SC','Microsoft YaHei',sans-serif";
      ctx.fillText(`${BRAND.claim} · ${BRAND.name}`, width / 2, y);

      y += 24;
      ctx.fillStyle = "#64748B";
      ctx.font = "500 13px 'PingFang SC','Microsoft YaHei',sans-serif";
      ctx.fillText("不含任何成员出发位置 · 所有分钟来自高德真实路线规划", width / 2, y);
      ctx.textAlign = "left";

      if (!cancelled) {
        setPosterUrl(canvas.toDataURL("image/png"));
      }
    }

    void renderPoster();
    return () => {
      cancelled = true;
    };
  }, [roomTitle, mode, hub, members, qrDataUrl, savedVsMidpoint]);

  const handleDownload = () => {
    if (!posterUrl) return;
    const link = document.createElement("a");
    link.href = posterUrl;
    link.download = `合点AI-时间AA账单-${hub.center.name}.png`;
    link.click();
  };

  const handleCopyImage = async () => {
    if (!posterUrl) return;
    try {
      const res = await fetch(posterUrl);
      const blob = await res.blob();
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setCopiedImg(true);
        setCopyNote(null);
        setTimeout(() => setCopiedImg(false), 2200);
        return;
      }
      setCopyNote("当前浏览器不支持直接复制图片，请点击左侧「下载账单 PNG」");
    } catch {
      setCopyNote("图片复制受浏览器权限限制，请直接下载 PNG 发送至微信群");
    }
  };

  return (
    <ToolDialog title="时间 AA 账单海报（群分享）" onClose={onClose}>
      <p className="text-xs text-slate-600">
        把每个人的实算分钟和占本人上限比例摊在账单上，纯本地生成，不含任何成员出发位置。
      </p>

      <div className="my-3 flex justify-center rounded-2xl border border-slate-200 bg-slate-950/90 p-3">
        {posterUrl ? (
          <img
            src={posterUrl}
            alt="合点 AI 时间 AA 账单海报"
            className="max-h-[54vh] w-auto rounded-xl shadow-2xl"
          />
        ) : (
          <div className="flex h-64 items-center gap-2 text-xs text-teal-200">
            <Sparkles className="h-4 w-4 animate-pulse" />
            <span>正在生成时间 AA 账单海报…</span>
          </div>
        )}
      </div>

      {copyNote && <p className="text-xs text-amber-700">{copyNote}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleDownload}
          disabled={!posterUrl}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>下载时间 AA 账单 PNG</span>
        </button>
        <button
          type="button"
          onClick={() => void handleCopyImage()}
          disabled={!posterUrl}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
        >
          {copiedImg ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copiedImg ? "已复制图片" : "复制图片发群"}</span>
        </button>
      </div>
    </ToolDialog>
  );
}
