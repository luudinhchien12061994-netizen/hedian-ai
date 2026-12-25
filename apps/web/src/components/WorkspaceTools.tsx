import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Layers,
  Loader2,
  Play,
  Terminal,
  Wand2,
  X,
} from "lucide-react";
import type { RoomCommandResult } from "@hedian/contracts";
import { api } from "../lib/api";
import { copyTextToClipboard } from "../lib/copy";

const examples = [
  { label:'谁多走了',text:'和原店比谁多走了多少？',isCommand:true },
  { label:'谁最远',text:'那谁最远？',isCommand:true },
  { label: "改成室内少换乘", text: "改成室内且少换乘", isCommand: true },
  { label: "带上爸妈少走路", text: "爸妈腿脚不好", isCommand: true },
  { label: "北京聚餐", text: "周五18点望京地铁、西二旗驾车、国贸地铁聚餐", isCommand: false },
  { label: "深圳合栖", text: "深圳南山和福田双人合栖选片区", isCommand: false },
  { label: "武汉咖啡", text: "武汉光谷广场和江汉路跨江约咖啡", isCommand: false },
];

export function CommandBar({
  onDraft,
  onRoomCommand,
  hasActiveRoom,
  llmConfigured,
}: {
  llmConfigured?: boolean;
  hasActiveRoom?: boolean;
  onDraft: (text: string, value: Awaited<ReturnType<typeof api.draft>>) => void;
  onRoomCommand?: (text: string) => Promise<RoomCommandResult | null>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history,setHistory]=useState<{question:string;summary:string;actions:string[]}[]>([]);
  const appliedNote=history.at(-1);

  async function submit(sentence: string, preferCommand?: boolean) {
    if (!sentence.trim() || busy) return;
    setText(sentence);
    setBusy(true);
    setError("");
    try {
      if (hasActiveRoom && onRoomCommand && preferCommand !== false) {
        const cmd = await onRoomCommand(sentence);
        if (cmd?.applied) {
          setHistory(prev=>[...prev.slice(-4),{question:sentence,summary:cmd.summary,actions:cmd.actions}]);
          setText('');
          return;
        }
        if(cmd&&!/新建|草稿/.test(cmd.summary))throw Error(cmd.summary);
      }
      onDraft(sentence, await api.draft(sentence));
    } catch (e) {
      const raw = e instanceof Error ? e.message : "解析失败";
      setError(
        /failed to fetch|networkerror|load failed/i.test(raw)
          ? "无法连接服务端，请检查服务是否在线后刷新重试"
          : raw,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-teal-200/75 bg-gradient-to-br from-white via-white to-teal-50/35 p-2 shadow-2xs">
      <div className="flex items-center justify-between gap-1">
        <label
          htmlFor="spatial-command"
          className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-800"
        >
          <Wand2 size={12} className="text-teal-600" />
          <span>{hasActiveRoom?'问路线，改需求':'一句话建局'}</span>
        </label>
        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
          {llmConfigured ? "大模型已接入" : "规则解析"}
        </span>
      </div>

      <form
        className="mt-1 flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(text);
        }}
      >
        <input
          id="spatial-command"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={hasActiveRoom ? "小周改成坐地铁，其他人不变" : "输入出发地、方式和聚会时间"}
          className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm outline-none transition focus:border-teal-500 lg:min-h-[30px] lg:text-xs"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          title="执行 AI 空间指令"
          aria-label="执行 AI 空间指令"
          className="hd-tap inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-2xs transition hover:bg-teal-700 disabled:opacity-40 lg:h-7.5 lg:w-7.5"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />}
        </button>
      </form>

      <div className="mt-1 flex flex-nowrap gap-1 overflow-x-auto pb-0.5 lg:flex-wrap lg:overflow-visible lg:pb-0">
        {examples.filter(item=>!!hasActiveRoom===item.isCommand).map((item) => (
          <button
            key={item.text}
            type="button"
            title={item.text}
            aria-label={item.label}
            disabled={busy}
            onClick={() => void submit(item.text, item.isCommand)}
            className="min-h-[36px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200/85 bg-slate-50/90 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-50 lg:min-h-0"
          >
            {item.label}
          </button>
        ))}
      </div>

      {appliedNote && (
        <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] text-emerald-900">
          {history.length>1&&<details className="mb-1 max-h-36 overflow-y-auto"><summary className="cursor-pointer">最近 {history.length-1} 次对话</summary>{history.slice(0,-1).map((item,i)=><p key={i} className="border-t py-1 break-all">{item.question}<br/>{item.summary} · {item.actions.join('，')}</p>)}</details>}
          <p className="break-all">{appliedNote.question}</p>
          <div className="flex items-center gap-1 font-semibold">
            <CheckCircle2 size={12} className="shrink-0 text-emerald-600" />
            <span>{appliedNote.summary}</span>
          </div>
          {appliedNote.actions.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {appliedNote.actions.map((act, i) => (
                <span key={i} className="rounded bg-white/90 px-1.5 py-0.5 text-[11px] text-emerald-800">
                  {act}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-rose-600">
          {error}
        </p>
      )}
    </section>
  );
}

export function ToolDialog({
  title,
  wide = false,
  tourAnchor,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  tourAnchor?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [onClose]);

  const dialog = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/52 p-2 backdrop-blur-[4px] sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-tour={tourAnchor}
        className={wide ? "tool-dialog tool-dialog--wide" : "tool-dialog"}
      >
        <header>
          <h2>{title}</h2>
          <button ref={closeBtnRef} type="button" aria-label="关闭" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(dialog, document.body) : dialog;
}

interface McpRunTrace {
  tool: string;
  paramsSummary: string;
  durationMs: number;
  status: "success" | "error";
  parsed: any;
  rawText: string;
  errorMsg?: string;
}

function parseMcpContent(raw: Record<string, unknown>): any {
  const result = raw?.result as Record<string, unknown> | undefined;
  const content = Array.isArray(result?.content) ? result.content : null;
  const textItem = content?.find(
    (c: any) => c && typeof c === "object" && typeof c.text === "string",
  ) as { text: string } | undefined;
  if (textItem?.text) {
    try {
      return JSON.parse(textItem.text);
    } catch {
      return { text: textItem.text };
    }
  }
  return result ?? raw;
}

interface McpToolCatalogItem {
  name: string;
  description: string;
  playgroundSupported?: boolean;
  example?: unknown;
}

const DEFAULT_MCP_TOOLS: McpToolCatalogItem[] = [
  {
    name: "draft_meetup",
    description: "按北京时间解析自然语言同城组局草稿（成员、出发地、方式、关怀）。",
    playgroundSupported: true,
    example: { text: examples[2].text },
  },
  {
    name: "compare_routes",
    description: "按成员时间预算与体感负担公式，对多候选逐人路线做确定性公平排序。",
    playgroundSupported: true,
    example: {
      members: [
        { mode: "transit", maxMinutes: 50 },
        { mode: "driving", maxMinutes: 45 },
      ],
      places: [
        {
          name: "示例方案 A（总时短但最远 35 分）",
          legs: [
            { minutes: 35, transfers: 0, walkingMinutes: 2 },
            { minutes: 20, transfers: 0, walkingMinutes: 2 },
          ],
        },
        {
          name: "示例方案 B（双方 30/28 分更均衡）",
          legs: [
            { minutes: 30, transfers: 0, walkingMinutes: 2 },
            { minutes: 28, transfers: 0, walkingMinutes: 2 },
          ],
        },
      ],
    },
  },
  {
    name: "find_fair_meeting_point",
    description: "通过本机合点 API 为自选城市的公共站点或预设计算会合点（本地 stdio MCP 可用）。",
    playgroundSupported: false,
    example: { presetId: "beijing" },
  },
];

export function Ecosystem({ onClose }: { onClose: () => void }) {
  const [path, setPath] = useState("apps/api/src/mcp.ts");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trace, setTrace] = useState<McpRunTrace | null>(null);
  const [tools, setTools] = useState<McpToolCatalogItem[]>(DEFAULT_MCP_TOOLS);
  const [catalogSource, setCatalogSource] = useState<"live" | "fallback">("fallback");
  const [selectedTool, setSelectedTool] = useState<"draft_meetup" | "compare_routes">("draft_meetup");
  const [argsDraft, setArgsDraft] = useState<string>(() =>
    JSON.stringify(DEFAULT_MCP_TOOLS[0].example, null, 2),
  );
  const [showEditor, setShowEditor] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .getMcpTools()
      .then((json) => {
        if (!alive || !json.tools.length) return;
        setTools(json.tools);
        setCatalogSource("live");
      })
      .catch(() => {
        // Keep static catalog fallback
      });
    return () => {
      alive = false;
    };
  }, []);

  const config = JSON.stringify(
    { mcpServers: { "hedian-local": { command: "node", args: [path] } } },
    null,
    2,
  );

  function defaultArgsFor(name: "draft_meetup" | "compare_routes"): unknown {
    const match = tools.find((t) => t.name === name) ?? DEFAULT_MCP_TOOLS.find((t) => t.name === name);
    if (match?.example !== undefined) return match.example;
    return name === "draft_meetup"
      ? { text: examples[2].text }
      : DEFAULT_MCP_TOOLS[1].example;
  }

  function selectTool(name: "draft_meetup" | "compare_routes") {
    setSelectedTool(name);
    setArgsDraft(JSON.stringify(defaultArgsFor(name), null, 2));
  }

  async function runListTools() {
    setBusy(true);
    const t0 = performance.now();
    try {
      const res = await api.playgroundList();
      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      const list = res.result.tools as McpToolCatalogItem[];
      if (list.length) {
        setTools(list);
        setCatalogSource("live");
      }
      setTrace({
        tool: "tools/list",
        paramsSummary: "JSON-RPC 2.0 协议自发现：查询当前在线 Playground 可用工具契约",
        durationMs,
        status: "success",
        parsed: res.result,
        rawText: JSON.stringify(res, null, 2),
      });
    } catch (e) {
      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      setTrace({
        tool: "tools/list",
        paramsSummary: "JSON-RPC 2.0 协议自发现（tools/list）",
        durationMs,
        status: "error",
        parsed: null,
        rawText: "",
        errorMsg: e instanceof Error ? e.message : "查询失败",
      });
    } finally {
      setBusy(false);
    }
  }

  async function run(name: "draft_meetup" | "compare_routes", customArgs?: unknown) {
    setBusy(true);
    setSelectedTool(name);
    let args: unknown = customArgs;
    if (args === undefined) {
      args = defaultArgsFor(name);
      setArgsDraft(JSON.stringify(args, null, 2));
    }
    const paramsSummary =
      customArgs !== undefined
        ? `自定义入参试跑 ${name}`
        : name === "draft_meetup"
          ? `文本草稿解析：「${examples[2].text}」`
          : "2 位成员（含个人绕行上限）对比 3 个输入候选（超限排除 · Pareto 支配 · 前沿最优）";

    const t0 = performance.now();
    try {
      const res = await api.playground(name, args);
      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      if (res && typeof res === "object" && "error" in res && (res as { error?: { message?: string } }).error) {
        const err = (res as { error: { message?: string; data?: { availableTools?: string[] } } }).error;
        const avail = err.data?.availableTools?.length
          ? `（可用工具：${err.data.availableTools.join(", ")}）`
          : "";
        setTrace({
          tool: name,
          paramsSummary,
          durationMs,
          status: "error",
          parsed: null,
          rawText: JSON.stringify(res, null, 2),
          errorMsg: `${err.message ?? "工具调用失败"}${avail}`,
        });
        return;
      }
      setTrace({
        tool: name,
        paramsSummary,
        durationMs,
        status: "success",
        parsed: parseMcpContent(res),
        rawText: JSON.stringify(res, null, 2),
      });
    } catch (e) {
      const durationMs = Math.max(1, Math.round(performance.now() - t0));
      setTrace({
        tool: name,
        paramsSummary,
        durationMs,
        status: "error",
        parsed: null,
        rawText: "",
        errorMsg: e instanceof Error ? e.message : "运行失败",
      });
    } finally {
      setBusy(false);
    }
  }

  function runCustomJson() {
    try {
      const parsed = JSON.parse(argsDraft);
      void run(selectedTool, parsed);
    } catch {
      setTrace({
        tool: selectedTool,
        paramsSummary: `自定义入参试跑 ${selectedTool}`,
        durationMs: 1,
        status: "error",
        parsed: null,
        rawText: "",
        errorMsg: "入参 JSON 语法有误，请检查引号与逗号后重试。",
      });
    }
  }

  return (
    <ToolDialog title="MCP / Skill 接入与调用链试跑" onClose={onClose}>
      <div className="space-y-4">
        {/* Intro */}
        <div className="rounded-2xl border border-teal-200/80 bg-teal-50/50 p-3 text-xs leading-relaxed text-teal-950">
          合点 AI 同时作为<strong>高德官方 MCP 消费方</strong>（右侧结果页「AI 找店」直连高德 MCP 周边与详情检索）以及<strong>本地 MCP Server 提供方</strong>，支持标准 JSON-RPC 2.0 工具自发现（<code className="rounded bg-white/80 px-1 font-mono text-[11px]">GET /api/v1/mcp/tools</code> 与 <code className="rounded bg-white/80 px-1 font-mono text-[11px]">tools/list</code>）。
        </div>

        {/* Tool Discovery Catalog */}
        <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900">
              MCP 工具契约清单（共 {tools.length} 项）
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500">
              {catalogSource === "live" ? "实时同步自 /api/v1/mcp/tools" : "内置契约目录"}
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {tools.map((t) => {
              const online = t.playgroundSupported !== false && (t.name === "draft_meetup" || t.name === "compare_routes");
              return (
                <div
                  key={t.name}
                  className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-2.5 text-[11px]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <code className="truncate font-mono font-bold text-teal-800">{t.name}</code>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                          online ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {online ? "在线可试跑" : "本地 stdio"}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-600">{t.description}</p>
                  </div>
                  {online && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(t.name as "draft_meetup" | "compare_routes")}
                      className="mt-2 inline-flex items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2 py-1 text-[11px] font-semibold text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
                    >
                      <Play size={11} />
                      <span>一键试跑</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Live Structured Invocation Chain Playground (O10) */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Layers className="h-4 w-4 text-teal-600" />
              <span>JSON-RPC 2.0 工具调用链可视化试跑</span>
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              只读纯算法 · 0 积分消耗
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runListTools()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-400 hover:bg-white disabled:opacity-50"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Terminal size={13} />}
              <span>探测 tools/list</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run("draft_meetup")}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              <span>运行 draft_meetup</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run("compare_routes")}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              <span>运行 compare_routes</span>
            </button>
            <button
              type="button"
              onClick={() => setShowEditor((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-teal-400 hover:text-teal-700"
            >
              <span>{showEditor ? "收起自定义入参" : "自定义入参试跑"}</span>
            </button>
          </div>

          {showEditor && (
            <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <span>目标工具：</span>
                  {(["draft_meetup", "compare_routes"] as const).map((toolName) => (
                    <button
                      key={toolName}
                      type="button"
                      onClick={() => selectTool(toolName)}
                      className={`rounded-lg px-2 py-0.5 font-mono text-[11px] transition ${
                        selectedTool === toolName
                          ? "bg-teal-600 font-bold text-white"
                          : "bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {toolName}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={runCustomJson}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  <Play size={11} />
                  <span>按下方 JSON 运行</span>
                </button>
              </div>
              <textarea
                value={argsDraft}
                onChange={(e) => setArgsDraft(e.target.value)}
                rows={5}
                spellCheck={false}
                aria-label="自定义 MCP 工具参数 JSON"
                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-900 p-2.5 font-mono text-[11px] text-teal-100 outline-none focus:border-teal-400"
              />
            </div>
          )}

          {trace && (
            <div className="mt-3 space-y-2.5" aria-live="polite">
              {/* Step 1 + Step 2: Structured Chain Cards */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-600 text-[10px] font-bold text-white">
                      1
                    </span>
                    <code className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-300">
                      {trace.tool === "tools/list" ? "tools/list" : `tools/call · ${trace.tool}`}
                    </code>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                      <Clock size={11} />
                      {trace.durationMs} ms
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        trace.status === "success"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {trace.status === "success" ? "调用成功" : "调用失败"}
                    </span>
                  </div>
                </div>
                <div className="mt-1.5 text-[11px] text-slate-600">
                  入参摘要：{trace.paramsSummary}
                </div>
              </div>

              {/* Step 3: Parsed Structured Result */}
              {trace.status === "error" ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  {trace.errorMsg}
                </div>
              ) : (
                <div className="rounded-xl border border-teal-200/80 bg-white p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                      2
                    </span>
                    <span>结构化返回结果</span>
                  </div>
                  <McpResultPreview tool={trace.tool} data={trace.parsed} />
                </div>
              )}

              {trace.rawText && (
                <details className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-[11px]">
                  <summary className="cursor-pointer font-semibold text-slate-600">
                    查看原始 JSON-RPC 2.0 报文
                  </summary>
                  <pre className="mt-2 max-h-44 overflow-auto rounded-xl bg-slate-900 p-3 font-mono text-[11px] text-teal-100">
                    {trace.rawText}
                  </pre>
                </details>
              )}
            </div>
          )}
        </div>

        {/* Stdio Client Config Card */}
        <div className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Terminal className="h-3.5 w-3.5 text-slate-600" />
              <span>本地客户端配置（Cursor / Claude Desktop / Antigravity）</span>
            </span>
          </div>

          <label className="mt-2 block text-[11px] font-medium text-slate-600">
            stdio 脚本路径
            <input
              value={path}
              onChange={(e) => {
                setPath(e.target.value);
                setCopied(false);
              }}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 outline-none focus:border-teal-500"
            />
          </label>
          <p className="mt-1 text-[10px] text-slate-500">
            从其他目录启动 AI 客户端时，填写本机绝对路径即可。
          </p>

          <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-900 p-3 font-mono text-[11px] text-teal-100">
            {config}
          </pre>

          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextToClipboard(config);
              if (ok) setCopied(true);
            }}
            className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-400 hover:text-teal-800"
          >
            {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
            <span>{copied ? "已复制客户端配置" : "复制客户端配置"}</span>
          </button>
        </div>
      </div>
    </ToolDialog>
  );
}

function McpResultPreview({ tool, data }: { tool: string; data: any }) {
  if (!data || typeof data !== "object") {
    return <div className="text-xs text-slate-600">{String(data ?? "无返回内容")}</div>;
  }

  if (tool === "tools/list" && Array.isArray(data.tools)) {
    return (
      <div className="space-y-1.5">
        {data.tools.map((item: any, idx: number) => (
          <div
            key={item.name ?? idx}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
          >
            <code className="font-mono font-bold text-teal-800">{String(item.name)}</code>
            <span className="text-[11px] text-slate-600">{String(item.description ?? "")}</span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === "compare_routes" && Array.isArray(data.candidates ?? data.ranked ?? data.places ?? data.items)) {
    const list: any[] = data.candidates ?? data.ranked ?? data.places ?? data.items;
    return (
      <div className="space-y-1.5">
        {data.basis && (
          <div className="text-[11px] text-slate-500">核验口径：{String(data.basis)}</div>
        )}
        {Array.isArray(data.rejected)&&data.rejected.map((r:{name:string;member:number;overSeconds:number;reason?:string},i:number)=><p key={i} className="break-all rounded-lg border-l-2 border-rose-400 bg-rose-50/60 px-2 py-1 text-xs text-rose-800">{r.name} · 成员 {r.member} {r.reason==='timeLimit'?'超过本人时间上限':'超过个人绕行上限'} {r.overSeconds} 秒，已排除</p>)}
        {!list.length&&<p className="text-xs text-slate-600">没有通过全部时间条件的候选。</p>}
        {list.map((item, idx) => {
          const mins: number[] = Array.isArray(item.minutes)
            ? item.minutes.map(Number).filter(Number.isFinite)
            : [];
          const maxMin =
            item.maxRawMinutes ??
            item.maxMinutes ??
            item.farthestMinutes ??
            (mins.length ? Math.max(...mins) : null);
          const rangeMin =
            item.rawRangeMinutes ??
            item.rangeMinutes ??
            item.spreadMinutes ??
            (mins.length ? Math.max(...mins) - Math.min(...mins) : null);
          const scoreVal =
            typeof item.score === "number"
              ? item.score
              : (item.score?.total ?? item.scoreTotal ?? item.fairnessScore);
          const paretoFlag = typeof item.paretoFront === "boolean" ? item.paretoFront : null;
          return (
            <div
              key={idx}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                idx === 0
                  ? "border-teal-200 bg-teal-50/70"
                  : "border-slate-100 bg-slate-50/70"
              }`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    idx === 0 ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  第 {idx + 1} 名
                </span>
                <span className="truncate font-semibold text-slate-900">
                  {item.name ?? `方案 ${idx + 1}`}
                </span>
                {paretoFlag === true && (
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    帕累托前沿
                  </span>
                )}
                {paretoFlag === false && (
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                    被前沿支配
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-slate-600">
                {maxMin != null && <span>最远 {Math.round(Number(maxMin))} 分</span>}
                {rangeMin != null && <span>差距 {Math.round(Number(rangeMin))} 分</span>}
                {scoreVal != null && (
                  <span className="rounded bg-white px-1.5 py-0.5 font-semibold text-teal-800">
                    J={Number(scoreVal).toFixed(3)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  if (tool === "draft_meetup" && Array.isArray(data.rows)) {
    return (
      <div className="space-y-2 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {data.city && (
            <span className="rounded-lg bg-teal-50 px-2 py-0.5 font-semibold text-teal-800">
              城市：{data.city}
            </span>
          )}
          {data.mode && (
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              模式：{data.mode === "hexie" ? "合栖" : "合聚"}
            </span>
          )}
          {data.dateTime && (
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
              时间：{data.dateTime.replace("T", " ")}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {data.rows.map((r: any, i: number) => (
            <div
              key={i}
              className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-1.5"
            >
              <span className="font-semibold text-slate-800">{r.name || `成员 ${i + 1}`}</span>
              <span className="text-[11px] text-slate-600">
                {r.address} · {r.travelMode}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Generic structured key-value summary
  const entries = Object.entries(data).slice(0, 6);
  return (
    <div className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
      {entries.map(([k, v]) => (
        <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
          <div className="text-[10px] text-slate-500">{k}</div>
          <div className="mt-0.5 truncate font-medium text-slate-800">
            {typeof v === "object" ? JSON.stringify(v) : String(v)}
          </div>
        </div>
      ))}
    </div>
  );
}
