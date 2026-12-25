// Offline build-time / maintenance script: extracts beijing (North positive case),
// beijing-1 (South restraint counterexample), and V7 8-group supplemental archive
// from ../../../docs/v7-trials.json into ../src/features/story/beijing1Archive.ts so
// apps/web has zero runtime dependency on files outside apps/web/src.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sourceUrl = new URL("../../../docs/v7-trials.json", import.meta.url);
const targetUrl = new URL("../src/features/story/beijing1Archive.ts", import.meta.url);

function extractBeijingTrial(rawTrials, id) {
  const trial = rawTrials.find((t) => t.id === id);
  if (!trial) {
    throw new Error(`${id} not found in v7-trials.json`);
  }

  const amapInterfaces = Object.entries(trial.interfaces ?? {}).filter(
    ([key]) => !key.startsWith("qianyu/"),
  );
  const totalSent = amapInterfaces.reduce(
    (sum, [, item]) => sum + Number(item?.sent ?? 0),
    0,
  );
  const totalCacheHits = amapInterfaces.reduce(
    (sum, [, item]) => sum + Number(item?.cacheHits ?? 0),
    0,
  );

  return {
    id: trial.id,
    city: "北京",
    dateTime: trial.dateTime,
    checked: trial.checked,
    feasible: trial.feasible,
    amapSentCalls: totalSent,
    amapCacheHits: totalCacheHits,
    qianyuCredits: trial.qianyu?.creditsConsumed ?? 0,
    timeComparable: Boolean(trial.timeComparable),
    members: trial.members.map((m) => ({
      station: m.station,
      mode: m.mode,
      limit: m.limit,
    })),
    ranked: trial.ranked.map((c) => ({
      name: c.name,
      seconds: c.seconds,
    })),
    midpoint: trial.midpoint,
  };
}

export function generateBeijingArchiveModuleSource(rawTrials) {
  if (!Array.isArray(rawTrials) || rawTrials.length === 0) {
    throw new Error("v7-trials.json is empty or invalid");
  }

  const beijingNorthData = extractBeijingTrial(rawTrials, "beijing");
  const beijing1Data = extractBeijingTrial(rawTrials, "beijing-1");

  const compactTrials = rawTrials.map((t) => ({
    id: t.id,
    memberCount: t.members.length,
    checked: t.checked,
    feasible: t.feasible,
    ranked: t.ranked.map((c) => ({
      name: c.name,
      seconds: c.seconds,
    })),
  }));

  return `// Generated offline by apps/web/scripts/extract-beijing1.mjs from V7 supplemental trial records.
// Static local archive inside apps/web/src — zero external file or network dependency at runtime.
import type { TravelMode } from "@hedian/contracts";

export interface ArchivedMember {
  readonly station: string;
  readonly mode: TravelMode;
  readonly limit: number;
}

export interface ArchivedCandidate {
  readonly name: string;
  readonly seconds: readonly number[];
}

export interface Beijing1Archive {
  readonly id: string;
  readonly city: string;
  readonly dateTime: string;
  readonly checked: number;
  readonly feasible: number;
  readonly amapSentCalls: number;
  readonly amapCacheHits: number;
  readonly qianyuCredits: number;
  readonly timeComparable: boolean;
  readonly members: readonly ArchivedMember[];
  readonly ranked: readonly ArchivedCandidate[];
  readonly midpoint: readonly number[];
}

export type BeijingArchive = Beijing1Archive;

export interface ArchivedTrialGroup {
  readonly id: string;
  readonly memberCount: number;
  readonly checked: number;
  readonly feasible: number;
  readonly ranked: readonly ArchivedCandidate[];
}

export const BEIJING_NORTH_ARCHIVE: BeijingArchive = ${JSON.stringify(beijingNorthData, null, 2)};

export const BEIJING1_ARCHIVE: Beijing1Archive = ${JSON.stringify(beijing1Data, null, 2)};

export const BEIJING_ARCHIVES = {
  beijing: BEIJING_NORTH_ARCHIVE,
  "beijing-1": BEIJING1_ARCHIVE,
} as const;

export type BeijingCaseId = keyof typeof BEIJING_ARCHIVES;

export const DEFAULT_BEIJING_CASE_ID: BeijingCaseId = "beijing";

export const V7_TRIALS_ARCHIVE: readonly ArchivedTrialGroup[] = ${JSON.stringify(compactTrials, null, 2)};
`;
}

const isMain =
  Boolean(process.argv[1]) &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isMain) {
  const rawTrials = JSON.parse(readFileSync(sourceUrl, "utf8"));
  const output = generateBeijingArchiveModuleSource(rawTrials);
  writeFileSync(targetUrl, output, "utf8");
  console.log(
    `Wrote ${fileURLToPath(targetUrl)} (beijing + beijing-1 archives, ${rawTrials.length} V7 supplemental groups).`,
  );
}

