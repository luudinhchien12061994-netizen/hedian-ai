import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Briefcase,
  CheckCircle2,
  HeartHandshake,
  Info,
  Milestone,
  ShieldCheck,
  X,
} from "lucide-react";
import { BRAND, TOUR_ANCHORS, VALUE } from "../../content/story";

interface Props {
  onClose: () => void;
  onStartTour?: () => void;
  onEnterDemo?: () => void;
}

export function ValuePage({ onClose, onStartTour, onEnterDemo }: Props) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (prevFocusRef.current && document.contains(prevFocusRef.current)) {
        prevFocusRef.current.focus();
      }
    };
  }, [onClose]);

  const drawer = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="社会价值与商业价值"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-[4px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-tour={TOUR_ANCHORS.value}
        className="relative flex h-full w-full max-w-3xl flex-col overflow-hidden bg-[#F9FBFA] text-slate-900 shadow-2xl"
      >
        {/* Sticky Drawer Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/90 bg-white px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-bold tracking-wide text-teal-700">
              <span>{BRAND.name}</span>
              <span className="text-slate-300">·</span>
              <span>{BRAND.claim}</span>
            </div>
            <h2 className="mt-0.5 truncate text-base font-extrabold text-slate-900 sm:text-lg">
              社会价值与商业价值
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="关闭价值页"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-200 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6">
          {/* 1. Social Value */}
          <section className="rounded-3xl border border-teal-200/80 bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex items-center gap-2 text-teal-800">
              <HeartHandshake className="h-5 w-5 shrink-0 text-teal-600" />
              <h3 className="text-sm font-extrabold sm:text-base">{VALUE.social.title}</h3>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {VALUE.social.points.map((pt) => (
                <div
                  key={pt.title}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5"
                >
                  <div className="text-xs font-bold text-slate-900 sm:text-sm">{pt.title}</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{pt.body}</p>
                </div>
              ))}
            </div>

            <div className="mt-3.5 flex items-start gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-900">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>{VALUE.social.note}</span>
            </div>
          </section>

          {/* 2. Business Value */}
          <section className="rounded-3xl border border-slate-200/90 bg-white p-4 shadow-2xs sm:p-5">
            <div className="flex items-center gap-2 text-slate-900">
              <Briefcase className="h-5 w-5 shrink-0 text-amber-600" />
              <h3 className="text-sm font-extrabold sm:text-base">{VALUE.business.title}</h3>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-700 sm:text-sm">
              {VALUE.business.thesis}
            </p>

            {/* Commercial Funnel Overview Strip */}
            <div className="mt-3.5 grid grid-cols-1 gap-2 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/80 via-white to-teal-50/70 p-3 text-[11px] sm:grid-cols-3">
              <div className="rounded-xl bg-white/90 p-2.5 shadow-2xs">
                <div className="font-bold text-amber-800">① 选址用了多久</div>
                <div className="mt-0.5 leading-relaxed text-slate-600">
                  从提出原店到房主确认，记录用时和未定下的场次。
                </div>
              </div>
              <div className="rounded-xl bg-white/90 p-2.5 shadow-2xs">
                <div className="font-bold text-teal-800">② 最后去了哪里</div>
                <div className="mt-0.5 leading-relaxed text-slate-600">
                  集合后由房主自报去向。投票、确认和导航点击分别统计。
                </div>
              </div>
              <div className="rounded-xl bg-white/90 p-2.5 shadow-2xs">
                <div className="font-bold text-slate-900">③ 下次还会用吗</div>
                <div className="mt-0.5 leading-relaxed text-slate-600">
                  30 天内再次组织活动的行为与口头复用意愿分开记录。
                </div>
              </div>
            </div>

            {/* Three Payers */}
            <div className="mt-4 space-y-2.5">
              {VALUE.business.payers.map((payer) => (
                <div
                  key={payer.who}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5"
                >
                  <div className="text-xs font-extrabold text-slate-900 sm:text-sm">
                    {payer.who}
                  </div>
                  <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                    <div className="rounded-xl bg-white p-2.5">
                      <dt className="text-[11px] font-semibold text-slate-500">买什么</dt>
                      <dd className="mt-0.5 leading-relaxed text-slate-700">{payer.buys}</dd>
                    </div>
                    <div className="rounded-xl bg-white p-2.5">
                      <dt className="text-[11px] font-semibold text-slate-500">怎么结算</dt>
                      <dd className="mt-0.5 leading-relaxed text-slate-700">{payer.settle}</dd>
                    </div>
                    <div className="rounded-xl bg-white p-2.5">
                      <dt className="text-[11px] font-semibold text-slate-500">验证指标</dt>
                      <dd className="mt-0.5 leading-relaxed text-slate-700">{payer.metric}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>

            {/* Fair ranking vs monetization boundary */}
            <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-teal-200/80 bg-teal-50/60 p-3.5 text-xs leading-relaxed text-teal-950">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
              <div>
                <div className="font-bold text-teal-900">排序中立原则</div>
                <p className="mt-0.5">{VALUE.business.principle}</p>
              </div>
            </div>

            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              成本结构：{VALUE.business.cost}
            </p>
          </section>

          {/* 3. Current Stage (Honest Disclosure) */}
          <section className="rounded-3xl border border-slate-900/10 bg-slate-900 p-4 text-slate-100 shadow-sm sm:p-5">
            <div className="flex items-center gap-2">
              <Milestone className="h-5 w-5 shrink-0 text-teal-300" />
              <h3 className="text-sm font-extrabold text-white sm:text-base">
                {VALUE.stage.title}
              </h3>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-teal-100/90 sm:text-sm">
              {VALUE.stage.body}
            </p>

            <ol className="mt-4 space-y-2">
              {VALUE.stage.steps.map((step, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2.5 rounded-2xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs leading-relaxed text-slate-200"
                >
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-400/20 font-mono text-[11px] font-bold text-teal-300">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* Footer Actions */}
        {(onStartTour || onEnterDemo) && (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200/90 bg-white px-4 py-3 sm:px-6">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
              <span>已完成公网部署与武汉 2 场线下实测，商业化待扩大验证</span>
            </span>
            <div className="flex items-center gap-2">
              {onStartTour && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartTour();
                  }}
                  className="min-h-[40px] rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-teal-700"
                >
                  评委 3 分钟导览
                </button>
              )}
              {onEnterDemo && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEnterDemo();
                  }}
                  className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  回到工作台
                </button>
              )}
            </div>
          </footer>
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(drawer, document.body) : drawer;
}
