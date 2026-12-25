"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import type { AskVsActDecision, ToolTrace } from "@/lib/types";

const DECISION_STYLES: Record<AskVsActDecision["mode"], string> = {
  ASK: "bg-sky-50 text-sky-700 ring-sky-200",
  ACT: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CONFIRM: "bg-amber-50 text-amber-800 ring-amber-200",
  REFUSE: "bg-red-50 text-red-700 ring-red-200",
};

export function ToolCallTrace({
  traces,
  decision,
}: {
  traces: ToolTrace[];
  decision?: AskVsActDecision;
}) {
  const [expanded, setExpanded] = useState(false);
  if ((!traces || traces.length === 0) && !decision) return null;

  const blockedCount = traces.filter((t) => t.isError).length;
  const totalMs = traces.reduce((sum, t) => sum + (t.durationMs || 0), 0);

  return (
    <div className="mb-2.5 rounded-xl border border-[#e7dfd5] bg-[#faf7f2] text-xs">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-[#f3ede4] rounded-xl"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Wrench className="h-3.5 w-3.5 text-[#f2541b]" />
          <span className="font-semibold text-[#3f3a34]">
            {traces.length} MCP tool {traces.length === 1 ? "call" : "calls"}
          </span>
          <span className="text-[#7b7368]">• {totalMs} ms</span>
          {decision && (
            <span
              title={decision.reason}
              className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ring-1 animate-badge-pop ${DECISION_STYLES[decision.mode]}`}
            >
              {decision.mode}
            </span>
          )}
          {blockedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 ring-1 ring-red-200 animate-badge-pop">
              <ShieldAlert className="h-3 w-3 animate-pulse" />
              {blockedCount} guardrail block{blockedCount > 1 ? "s" : ""}
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-[#7b7368]" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-[#7b7368]" />
        )}
      </button>

      {expanded && (
        <div className="divide-y divide-[#ebe4da] border-t border-[#e7dfd5] px-3 py-1 animate-fade-in">
          {traces.map((t, idx) => (
            <div key={idx} className="py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {t.isError ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-red-600 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  )}
                  <code className="font-mono font-semibold text-[#1f1c18]">
                    {t.toolName}
                  </code>
                </div>
                <span className="font-mono text-[10px] text-[#8a8175]">
                  {t.durationMs}ms
                </span>
              </div>
              {Object.keys(t.args ?? {}).length > 0 && (
                <pre className="overflow-x-auto rounded-lg bg-white p-2 font-mono text-[10px] text-[#554e46] ring-1 ring-[#ede7de]">
                  {JSON.stringify(t.args, null, 2)}
                </pre>
              )}
              <pre
                className={`max-h-40 overflow-auto rounded-lg p-2 font-mono text-[10px] ring-1 ${
                  t.isError
                    ? "bg-red-50/70 text-red-800 ring-red-200"
                    : "bg-white text-[#413c36] ring-[#ede7de]"
                }`}
              >
                {typeof t.result === "string"
                  ? t.result
                  : JSON.stringify(t.result, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
