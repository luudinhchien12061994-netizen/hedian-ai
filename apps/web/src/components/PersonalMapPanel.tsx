import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Car,
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Navigation,
  QrCode,
  Share2,
} from "lucide-react";
import type { Hub, Member, Mode, PersonalMap, Profile } from "@hedian/contracts";
import { copyTextToClipboard } from "../lib/copy";
import { SharePosterModal } from "./SharePosterModal";

interface Props {
  roomTitle?: string;
  members?: Member[];
  profile?: Profile | null;
  hub: Hub;
  mode: Mode;
  personalMap: PersonalMap | null;
  loading: boolean;
  jobId?: string;
  version?: number;
  onGenerate: () => void;
  onOpenPublishModal: () => void;
}

export function PersonalMapPanel({
  roomTitle = "合点 AI 公平方案",
  members = [],
  profile = null,
  hub,
  mode,
  personalMap,
  loading,
  jobId,
  version,
  onGenerate,
  onOpenPublishModal,
}: Props) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);

  const schemaUrl = personalMap?.schemaUrl ?? hub.deeplinks.personalMapUrl;

  useEffect(() => {
    if (!schemaUrl) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(schemaUrl, {
      width: 220,
      margin: 1,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(personalMap?.qrCodeUrl ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [schemaUrl, personalMap?.qrCodeUrl]);

  const navUrl =
    personalMap?.navigationUrl ??
    `https://uri.amap.com/navigation?to=${hub.center.coord.lon.toFixed(6)},${hub.center.coord.lat.toFixed(6)},${encodeURIComponent(hub.center.name)}&mode=car&callnative=1`;
  const taxiUrl =
    personalMap?.taxiUrl ??
    hub.deeplinks.taxiUrls[0] ??
    `https://uri.amap.com/marker?position=${hub.center.coord.lon.toFixed(6)},${hub.center.coord.lat.toFixed(6)}&name=${encodeURIComponent(hub.center.name)}&callnative=1`;

  const copyShareText = async () => {
    const stopsText =
      hub.microItinerary.length > 1
        ? `串联站点：${hub.microItinerary.map((s) => s.name).join(" → ")}\n`
        : "";
    const text = `【合点 AI · ${mode === "heju" ? "公平组局方案" : "通勤生活圈踩盘"}】\n📍 推荐地点：${hub.center.name}（最远的人 ${Math.round(hub.maxRawMinutes)} 分钟，快慢只差 ${Math.round(hub.rawRangeMinutes)} 分钟）\n${stopsText}${schemaUrl ? `🗺️ 高德专属地图直达：${schemaUrl}` : `🧭 高德导航：${navUrl}`}`;
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-3.5">
      {/* Official Amap MCP Personal Map Card */}
      <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/90 via-white to-emerald-50/60 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-600/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
              <QrCode className="h-3 w-3" />
              高德专属地图
            </div>
            <h4 className="mt-1.5 text-sm font-bold text-slate-900">
              {mode === "heju" ? "一键导入高德 App 赴约专属地图" : "一键生成周末实地踩盘专属地图"}
            </h4>
            <p className="mt-0.5 text-xs text-slate-600">
              自动把推荐地点和顺路站点打包进高德地图 App，手机扫码即可直接查看和导航（每次 1 积分，24 小时内重复查看免费）。
            </p>
          </div>
        </div>

        {!schemaUrl ? (
          <button
            type="button"
            disabled={loading || !hub.center.poiId}
            onClick={onGenerate}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在调用千舆 personal-map 生成专属地图…</span>
              </>
            ) : hub.center.poiId ? (
              <>
                <QrCode className="h-4 w-4" />
                <span>生成高德官方专属地图与唤端二维码（1 积分）</span>
              </>
            ) : (
              <span>当前地点没有对应商铺编号，可直接用下方高德导航或打车</span>
            )}
          </button>
        ) : (
          <div className="mt-3 flex flex-col items-center rounded-xl border border-slate-200/80 bg-white p-3.5 text-center shadow-xs">
            <details open className="w-full">
              <summary className="cursor-pointer text-xs font-semibold text-teal-800">
                高德专属地图唤端二维码（手机扫码直达）
              </summary>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="高德专属地图扫码唤端二维码"
                  className="mx-auto mt-2.5 h-40 w-40 rounded-xl border border-slate-100 p-1.5 shadow-xs"
                />
              )}
              <div className="mt-2 text-xs font-semibold text-slate-800">
                使用手机「高德地图 App」扫码一键导入全部点位
              </div>
              <div className="mt-1 max-w-full truncate rounded bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-500">
                {schemaUrl}
              </div>
            </details>
            <div className="mt-2.5 flex w-full gap-2">
              <a
                href={schemaUrl}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-teal-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>本机唤起高德专属地图</span>
              </a>
              <button
                type="button"
                onClick={copyShareText}
                className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "已复制" : "复制群通知"}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Direct Navigation & Taxi Deeplinks */}
      <div className="grid grid-cols-2 gap-2">
        <a
          href={navUrl}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-teal-500 hover:text-teal-700"
        >
          <Navigation className="h-3.5 w-3.5 text-teal-600" />
          <span>一键高德导航到终点</span>
        </a>
        <a
          href={taxiUrl}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-amber-500 hover:text-amber-700"
        >
          <Car className="h-3.5 w-3.5 text-amber-600" />
          <span>高德打车 / 落客点确认</span>
        </a>
      </div>

      {/* Consumer Shareable Time AA Bill Poster */}
      <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-slate-900 via-slate-800 to-teal-900 p-3.5 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-teal-200">
            <ImageIcon className="h-3.5 w-3.5 text-teal-400" />
            <span>一键生成「时间 AA 账单」海报</span>
          </div>
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium text-teal-100">
            纯本地 PNG
          </span>
        </div>
        <p className="mt-1 text-[11px] text-slate-300">
          每人一行实算分钟与占本人上限比例，附上推荐地点与高德地图码，发进微信群一键拍板。
        </p>
        <button
          type="button"
          onClick={() => setPosterOpen(true)}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-teal-400"
        >
          <ImageIcon className="h-3.5 w-3.5" />
          <span>预览并导出时间 AA 账单海报</span>
        </button>
      </div>

      {/* Community Ecosystem Loop: Publish to Plaza */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <MapPin className="h-3.5 w-3.5 text-indigo-600" />
            <span>沉淀至「同城宝藏局地图广场」</span>
          </div>
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
            不含个人位置
          </span>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          只公开主题、偏好标签和推荐公共地点，不含任何成员的出发位置和个人路线，方便同城朋友换成自己的位置重算。
        </p>
        <button
          type="button"
          onClick={onOpenPublishModal}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50"
        >
          <Share2 className="h-3.5 w-3.5" />
          <span>发布为宝藏局模板卡片</span>
        </button>
      </div>

      {posterOpen && (
        <SharePosterModal
          roomTitle={roomTitle}
          mode={mode}
          hub={hub}
          members={members}
          profile={profile}
          personalMap={personalMap}
          qrDataUrl={qrDataUrl}
          jobId={jobId}
          version={version}
          onClose={() => setPosterOpen(false)}
        />
      )}
    </div>
  );
}
