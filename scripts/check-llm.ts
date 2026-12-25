const baseUrl = (process.env.HEDIAN_SMOKE_URL ?? "http://127.0.0.1:3001").replace(/\/+$/, "");
const startedAt = performance.now();
const safeJson = async (path: string, init?: RequestInit) => {
  const response = await fetch(`${baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${path}`);
  return response.json() as Promise<Record<string, any>>;
};

try {
  const config = await safeJson("/api/v1/config/map");
  const draft = await safeJson("/api/v1/draft", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "北京三里屯附近，想找室内咖啡馆", model: true }),
  });
  const result = {
    llmConfigured: config.llmConfigured === true,
    draftSource: typeof draft.source === "string" ? draft.source : "unknown",
    sampleMode: typeof draft.mode === "string" ? draft.mode : null,
    samplePrefs: draft.preferences ?? null,
    latencyMs: Math.round(performance.now() - startedAt),
  };
  console.log(JSON.stringify(result));
  if (!result.llmConfigured || result.draftSource !== "model" || !result.sampleMode || !result.samplePrefs) process.exitCode = 1;
} catch (error) {
  const message = error instanceof Error ? error.message : "LLM smoke check failed";
  console.error(JSON.stringify({ error: message }));
  process.exitCode = 1;
}
