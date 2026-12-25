import { useEffect, useId, useState } from "react";
import { budgetHint } from "../lib/constants";

const BUDGET_PRESETS = [15, 30, 45, 60, 75, 90, 120] as const;
const parseBudget = (text: string) => {
  const n = Number(text);
  return text.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= 240 ? n : null;
};

/**
 * 个人时间上限输入（1–240 分钟，与契约一致）。低于 10 分钟只给琥珀色温和提示、不拦截：
 * 近邻步行碰头是合法场景。commitOnBlur 用于直接写回服务端的编辑表单，避免每敲一个数字就请求一次。
 */
export function BudgetField({
  value,
  onChange,
  label = "时间上限",
  commitOnBlur = false,
  showHint = true,
  className = "",
}: {
  value: number;
  onChange: (minutes: number) => void;
  label?: string;
  commitOnBlur?: boolean;
  showHint?: boolean;
  className?: string;
}) {
  const listId = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const typed = parseBudget(text);
  const commit = () => {
    if (typed == null) setText(String(value));
    else if (typed !== value) onChange(typed);
  };
  const hint = budgetHint(typed ?? value);
  return (
    <div className={className}>
      <label className="inline-flex items-center gap-1 text-xs text-slate-600 lg:text-[11px]">
        <span className="shrink-0">{label}</span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={240}
          step={1}
          list={listId}
          value={text}
          aria-label={`${label}（分钟）`}
          onChange={(e) => {
            setText(e.target.value);
            const n = parseBudget(e.target.value);
            if (!commitOnBlur && n != null) onChange(n);
          }}
          onBlur={commitOnBlur ? commit : () => typed == null && setText(String(value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className={`min-h-[40px] w-[4.5rem] rounded-lg border bg-white px-2 py-1 text-base outline-none focus:border-teal-500 lg:min-h-0 lg:py-0.5 lg:text-xs ${hint ? "border-amber-400" : "border-slate-200"}`}
        />
        <span className="shrink-0">分钟</span>
      </label>
      <datalist id={listId}>
        {BUDGET_PRESETS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      {showHint && hint && <BudgetHintNote text={hint} />}
    </div>
  );
}

export function BudgetHintNote({ text }: { text: string }) {
  return (
    <p
      role="status"
      className="mt-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] leading-relaxed text-amber-800"
    >
      {text}
    </p>
  );
}
