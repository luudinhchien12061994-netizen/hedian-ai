import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  COMPUTE_STAGES,
  QIANYU_ISOCHRONE_MAX_MINUTES,
  QIANYU_ISOCHRONE_MEMBER_LIMIT,
  QIANYU_PROFILE_DEFINITION,
  SCORE_TERMS,
  VIBRANCY_FORMULA,
  disabledTermReason,
  formatDeviceCount,
  isochroneSubsetNote,
  vibrancyFromDevices,
} from "../src/lib/constants.ts";
import { CAPABILITIES, TOUR_ANCHORS, TOUR_STEPS, fillTemplate } from "../src/content/story.ts";

// V5.1：千舆口径必须与后端真实规则一致，且不把「观测窗口内的到访规模」说成实时客流。

test("vibrancy formula mirrors engine profileVibrancy(): min(1, log10(max(10, devices)) / 6)", () => {
  // 214,539 台是北京示范第一名在千舆观测窗口内的到访设备数；0.8885843753293775 是引擎写进结果的活力值。
  assert.ok(Math.abs(vibrancyFromDevices(214539)! - 0.8885843753293775) < 1e-12);
  assert.equal(vibrancyFromDevices(1_000_000), 1);
  assert.equal(vibrancyFromDevices(10_000_000), 1, "capped at 1");
  assert.equal(vibrancyFromDevices(3), 1 / 6, "tiny counts floor at log10(10)");
  assert.equal(vibrancyFromDevices(null), null);
  assert.equal(vibrancyFromDevices(-1), null);
  assert.equal(vibrancyFromDevices(1.5), null, "non-integer device counts are rejected like the engine does");
  assert.match(VIBRANCY_FORMULA, /log10\(到访设备数\) ÷ 6/);
});

test("device counts render as 万台 / 台 without the word 活跃 or 实时", () => {
  assert.equal(formatDeviceCount(214539), "21.5 万台");
  assert.equal(formatDeviceCount(8642), "8,642 台");
  assert.equal(formatDeviceCount(0), null);
  assert.equal(formatDeviceCount(Number.NaN), null);
});

test("isochrone subset note is explicit about 3/N and that every member is still route-checked", () => {
  assert.equal(QIANYU_ISOCHRONE_MEMBER_LIMIT, 3);
  assert.equal(QIANYU_ISOCHRONE_MAX_MINUTES, 60);
  assert.equal(isochroneSubsetNote(2), null);
  assert.equal(isochroneSubsetNote(3), null);
  const note = isochroneSubsetNote(8)!;
  assert.match(note, /前 3 位成员（3\/8）/);
  assert.match(note, /空间参照/);
  assert.match(note, /全部 8 位成员的准入与公平得分均按各自真实路网逐人核验/);
});

test("score ledger and stage labels use 到访规模 wording, never 实时/当前人气", () => {
  const vib = SCORE_TERMS.find((t) => t.key === "vibrancy")!;
  assert.match(vib.label, /到访规模/);
  assert.match(vib.plain, /不是实时客流/);
  assert.match(QIANYU_PROFILE_DEFINITION, /不是此刻的实时客流/);
  assert.equal(COMPUTE_STAGES.find((s) => s.key === "qianyu_enrichment")!.label, "周边到访规模");
});

test("disabled-term reasons stay true before and after the engine's exposure / profile changes", () => {
  const weather = disabledTermReason("weather", "heju", "fresh");
  assert.match(weather, /已取得天气预报/);
  assert.match(weather, /室外步行暴露/);
  const vib = disabledTermReason("vibrancy", "heju", "fresh");
  assert.match(vib, /千舆到访画像不全/);
  assert.match(vib, /同组每个候选都有画像时才计入/);
});

test("judge-facing copy never calls 千舆 profiles real-time or current crowd", () => {
  const banned = /实时人气|当前人气|实时客流量|实时到访/;
  const files = ["../src/content/story.ts", "../src/lib/constants.ts", "../src/features/spatial/ResultsPanel.tsx"];
  for (const f of files) {
    const text = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.doesNotMatch(text, banned, f);
  }
  const profileCap = CAPABILITIES.find((c) => c.provider.includes("单地点画像"))!;
  assert.match(profileCap.role, /不是实时客流/);
});

test("tour structure is unchanged for the acceptance script; qianyu step keeps its anchor and fills devices", () => {
  const step = TOUR_STEPS.find((s) => s.id === "qianyu")!;
  assert.equal(step.anchor, TOUR_ANCHORS.tabQianyu);
  assert.equal(TOUR_ANCHORS.tabQianyu, "tab-qianyu");
  assert.deepEqual(step.action, { kind: "resultsTab", tab: "qianyu" });
  assert.equal(fillTemplate(step.live!, { devices: "214,539" }), "千舆观测窗口内，推荐点周边 500 米到访设备约 214,539 台；它反映到访规模，不是此刻的实时客流。");
  assert.equal(fillTemplate(step.live!, {}), null);
  assert.equal(TOUR_STEPS.length, 14);
});

test("the results tab label stays 周边人气 so the v4 acceptance locator keeps working", () => {
  const panel = readFileSync(new URL("../src/features/spatial/ResultsPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /\["qianyu", "周边人气", Sparkles\]/);
});
