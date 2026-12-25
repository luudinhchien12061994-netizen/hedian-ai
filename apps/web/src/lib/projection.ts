export interface JobScope { room: string | null; epoch: number; job: string | null }

export function sameScope(a: JobScope, b: JobScope) {
  return a.room === b.room && a.epoch === b.epoch && a.job === b.job;
}

export function acceptsResult(current: JobScope, request: JobScope, floor: number, result: { jobId: string; permissionVersion?: number }) {
  return !!current.room && sameScope(current, request) && current.job === result.jobId && (result.permissionVersion ?? 0) >= floor;
}

export function acceptsSnapshot(current: JobScope, request: JobScope, room: string, version: number, sequence: number, floor: number, priorSequence: number) {
  return room === request.room && room === current.room && request.epoch === current.epoch && version >= floor && sequence >= priorSequence;
}

export function barPercent(minutes: number, axis: number) {
  return axis > 0 ? Math.min(100, Math.max(0, minutes / axis * 100)) : 0;
}
