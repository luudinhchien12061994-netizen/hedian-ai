import archive from '../../../../../docs/chengdu-run.json' with { type: 'json' };

export const chengduCaps = [10, 12, 13] as const;
export type ChengduCap = typeof chengduCaps[number];
const names = ['小林', '小周', '阿陈'];
const modes: Record<string, string> = { transit: '公交', driving: '驾车', bicycling: '骑行' };
const sum = (seconds: number[]) => seconds.reduce((a, b) => a + b, 0);

export function chengduCase(changed: boolean, cap: ChengduCap) {
  const run = changed ? archive.changed : archive.first;
  const original = run.ranked.find(row => row.name === run.original)!;
  const candidate = run.ranked[0];
  const rows = candidate.seconds.map((seconds, i) => {
    const before = original.seconds[i];
    return { name: names[i], station: archive.stations[i], mode: modes[run.modes[i]], before, seconds,
      delta: seconds - before, excess: Math.max(0, seconds - before - cap * 60) };
  });
  // Keep each archived trip paired with its own original venue and mode.
  const allowed = run.ranked.filter(row => sum(row.seconds) - sum(original.seconds) <= 600 &&
    row.seconds.every((seconds, i) => seconds - original.seconds[i] <= cap * 60));
  return { rows, original: run.original, candidate: candidate.name, count: allowed.length, feasible: run.feasible,
    eligible: allowed.includes(candidate), extra: sum(rows.map(row => Math.max(0, row.delta))),
    longest: Math.max(...candidate.seconds) - Math.max(...original.seconds),
    net: sum(candidate.seconds) - sum(original.seconds), departure: run.departure, observed: run.finishedAt,
    calls: run.lbsCalls, credits: run.credits };
}
