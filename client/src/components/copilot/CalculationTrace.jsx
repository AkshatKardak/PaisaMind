import { Calculator, FileCheck } from "lucide-react";

const formatValue = (val) => {
  if (val === null || val === undefined) return "—";
  if (typeof val === "boolean") return val ? "true" : "false";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
};

/**
 * Renders the deterministic calculation trace underneath every Copilot answer
 * so tool name, inputs, formula, intermediate values, and final figure are auditable.
 */
export default function CalculationTrace({ traces = [], toolCalls = [], compact = false }) {
  const normalizedTraces =
    Array.isArray(traces) && traces.length > 0
      ? traces
      : (toolCalls || []).map((tc) => tc?.trace).filter(Boolean);

  if (!normalizedTraces.length) return null;

  return (
    <div
      data-testid="calculation-trace"
      className={`mt-3 pt-3 border-t border-[var(--border)] space-y-2.5 ${compact ? "text-[11px]" : "text-xs"}`}
    >
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-500">
        <Calculator size={12} />
        <span>Calculation Trace ({normalizedTraces.length})</span>
      </div>

      {normalizedTraces.map((trace, idx) => (
        <div
          key={`${trace.toolName}-${idx}`}
          data-testid={`trace-item-${idx}`}
          className="rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] p-3 space-y-2"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-1.5">
            <span className="font-mono font-semibold text-emerald-500 flex items-center gap-1.5">
              <FileCheck size={12} />
              <span data-testid="trace-tool-name">{trace.toolName}</span>
            </span>
            {trace.finalFigure && (
              <span
                data-testid="trace-final-figure"
                className="font-mono font-bold text-[var(--text-primary)] bg-indigo-500/10 px-2 py-0.5 rounded-md"
              >
                {trace.finalFigure.label}: {trace.finalFigure.formatted}
              </span>
            )}
          </div>

          <div>
            <span className="font-semibold text-[var(--text-secondary)]">Inputs: </span>
            <code data-testid="trace-inputs" className="font-mono text-[11px] text-[var(--text-primary)] break-all">
              {JSON.stringify(trace.inputs || {})}
            </code>
          </div>

          <div>
            <span className="font-semibold text-[var(--text-secondary)]">Formula: </span>
            <span data-testid="trace-formula" className="font-mono text-[11px] text-[var(--text-primary)]">
              {trace.formula}
            </span>
          </div>

          {trace.intermediateValues && (
            <div data-testid="trace-intermediates" className="space-y-1">
              <div className="font-semibold text-[var(--text-secondary)]">Intermediate Values:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-[11px]">
                {Object.entries(trace.intermediateValues).map(([k, v]) => (
                  <div
                    key={k}
                    className="flex justify-between gap-2 px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border)]"
                  >
                    <span className="text-[var(--text-secondary)]">{k}</span>
                    <span className="text-[var(--text-primary)] truncate">{formatValue(v)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
