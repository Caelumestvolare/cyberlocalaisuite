import { useState } from "react";
import { Loader2, Play, Save, Trash2, FileCode } from "lucide-react";
import type {
  MarketQuote,
  PaperPortfolio,
  PythonRunResult,
  WorkspaceFile,
} from "../types/suite";
import { isPyodideLoaded } from "../lib/pyodide";

interface PythonLabViewProps {
  code: string;
  onChangeCode: (next: string) => void;
  files: WorkspaceFile[];
  quotes: Record<string, MarketQuote>;
  portfolio: PaperPortfolio;
  onRunPython: (
    code: string,
    onStatus?: (msg: string) => void
  ) => Promise<PythonRunResult>;
  onSaveToWorkspace: (name: string, content: string) => void;
}

const SNIPPETS = [
  {
    label: "Market Snapshot",
    code: `quotes = CIPHER_CONTEXT.get("quotes", {})
print("Cached live tickers:", len(quotes))
for sym, q in quotes.items():
    print(f"{sym:<10} \${q['price']:>10.2f}  ({q['changePercent']:+.2f}%)")`,
  },
  {
    label: "Portfolio Valuation",
    code: `portfolio = CIPHER_CONTEXT.get("portfolio", {})
quotes = CIPHER_CONTEXT.get("quotes", {})
cash = portfolio.get("cash", 0.0)
equity = 0.0
for pos in portfolio.get("positions", []):
    sym = pos["symbol"]
    px = quotes.get(sym, {}).get("price", pos["avgCost"])
    val = pos["shares"] * px
    pnl = (px - pos["avgCost"]) * pos["shares"]
    equity += val
    print(f"{sym:<6} {pos['shares']:>6} sh @ \${px:>8.2f}  Val: \${val:>10.2f}  PnL: \${pnl:>+9.2f}")
print("-" * 62)
print(f"Cash: \${cash:,.2f} | Equity: \${equity:,.2f} | Total: \${cash + equity:,.2f}")`,
  },
  {
    label: "Kelly Sizing",
    code: `def kelly_fraction(win_prob, reward_to_risk):
    q = 1.0 - win_prob
    return max(0.0, (win_prob * reward_to_risk - q) / reward_to_risk)

for p in [0.45, 0.52, 0.58, 0.65]:
    f = kelly_fraction(p, 1.8)
    print(f"Win Rate {p*100:.0f}% (1.8R) -> Full Kelly: {f*100:.1f}% | Half Kelly: {f*50:.1f}%")`,
  },
  {
    label: "List Workspace Files",
    code: `import os
print("Files mounted in /workspace:")
for name in sorted(os.listdir("/workspace")):
    size = os.path.getsize(f"/workspace/{name}")
    print(f"  {name:<30} {size:>8} bytes")`,
  },
];

export function PythonLabView({
  code,
  onChangeCode,
  files,
  quotes,
  portfolio,
  onRunPython,
  onSaveToWorkspace,
}: PythonLabViewProps) {
  const [running, setRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [output, setOutput] = useState<PythonRunResult | null>(null);
  const [saveName, setSaveName] = useState("notebook_script.py");
  const [savedNotice, setSavedNotice] = useState(false);

  const pythonFiles = files.filter((f) => f.language === "python");

  const handleRun = async () => {
    if (running) return;
    setRunning(true);
    setStatusMsg(isPyodideLoaded() ? "Executing..." : "Loading Pyodide runtime...");
    try {
      const res = await onRunPython(code, (msg) => setStatusMsg(msg));
      setOutput(res);
    } finally {
      setRunning(false);
      setStatusMsg(null);
    }
  };

  const handleSave = () => {
    const clean = saveName.trim() || "script.py";
    const finalName = clean.endsWith(".py") ? clean : `${clean}.py`;
    onSaveToWorkspace(finalName, code);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      {/* Left Context Rail */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/[0.08] bg-[#0F1218] lg:w-64 lg:border-b-0 lg:border-r">
        <div className="border-b border-white/[0.08] px-4 py-3">
          <div className="text-xs font-medium text-[#98A2B3]">
            In-Browser Python (Pyodide)
          </div>
          <div className="mt-1 text-[11px] text-[#667085]">
            {Object.keys(quotes).length} live quotes · {portfolio.positions.length}{" "}
            positions · {files.length} mounted files
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-5">
          <div>
            <div className="mb-2 text-[11px] font-medium text-[#667085]">
              Load Workspace Script
            </div>
            <div className="space-y-1">
              {pythonFiles.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onChangeCode(f.content);
                    setSaveName(f.name);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left font-mono text-xs text-[#CBD2DF] hover:bg-white/[0.05] cursor-pointer"
                >
                  <FileCode className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">{f.name}</span>
                </button>
              ))}
              {pythonFiles.length === 0 && (
                <p className="text-xs text-[#667085]">No .py files saved yet.</p>
              )}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[11px] font-medium text-[#667085]">
              Starter Snippets
            </div>
            <div className="space-y-1">
              {SNIPPETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => onChangeCode(s.code)}
                  className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-[#98A2B3] hover:bg-white/[0.05] hover:text-[#E6E9EF] cursor-pointer"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Editor & Output Split */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0B0D11]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0D1016] px-5 py-2.5">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              className="w-48 rounded-md border border-white/[0.1] bg-[#141821] px-2.5 py-1.5 font-mono text-xs text-[#E6E9EF] outline-none focus:border-emerald-500/60"
            />
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 rounded-md border border-white/[0.1] px-2.5 py-1.5 text-xs font-medium text-[#CBD2DF] hover:bg-white/[0.05] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{savedNotice ? "Saved" : "Save File"}</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            {statusMsg && (
              <span className="text-xs text-[#98A2B3]">{statusMsg}</span>
            )}
            <button
              type="button"
              onClick={() => setOutput(null)}
              className="rounded-md border border-white/[0.08] p-1.5 text-[#98A2B3] hover:bg-white/[0.05] hover:text-[#E6E9EF] cursor-pointer"
              title="Clear console"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRun}
              disabled={running}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-[#062118] hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{running ? "Running" : "Run Script"}</span>
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2">
          <textarea
            value={code}
            onChange={(e) => onChangeCode(e.target.value)}
            spellCheck={false}
            placeholder="# Write Python code using standard library or CIPHER_CONTEXT..."
            className="min-h-0 resize-none border-b border-white/[0.08] bg-[#0B0D11] p-5 font-mono text-[13.5px] leading-relaxed text-[#E6E9EF] outline-none"
          />

          <div className="flex min-h-0 flex-col bg-[#090B0F]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-2 text-[11px] text-[#667085]">
              <span>Console Output</span>
              {output && (
                <span className="font-mono tabular-nums">
                  {output.durationMs} ms
                </span>
              )}
            </div>
            <div className="flex-1 overflow-y-auto p-5 font-mono text-[13px] leading-relaxed">
              {!output && (
                <span className="text-[#667085]">
                  Click Run Script to execute inside WebAssembly CPython.
                  CIPHER_CONTEXT exposes your cached market quotes, paper portfolio,
                  and mounted /workspace files.
                </span>
              )}
              {output?.stdout && (
                <pre className="whitespace-pre-wrap text-emerald-300">
                  {output.stdout}
                </pre>
              )}
              {output?.stderr && (
                <pre className="mt-2 whitespace-pre-wrap text-amber-300">
                  {output.stderr}
                </pre>
              )}
              {output?.result !== undefined && output.result !== "None" && (
                <pre className="mt-2 whitespace-pre-wrap text-[#F3F6FA]">
                  {"=> "}
                  {output.result}
                </pre>
              )}
              {output?.error && (
                <pre className="mt-2 whitespace-pre-wrap text-red-400">
                  {output.error}
                </pre>
              )}
              {output &&
                !output.stdout &&
                !output.stderr &&
                !output.error &&
                (output.result === undefined || output.result === "None") && (
                  <span className="text-[#667085]">
                    Completed with no stdout output.
                  </span>
                )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
