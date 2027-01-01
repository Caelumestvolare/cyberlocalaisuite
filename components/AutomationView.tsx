import { AlertTriangle, ShieldCheck } from "lucide-react";
import type { ModelEntry, PaperAutomationSettings } from "../types/suite";

interface AutomationViewProps {
  settings: PaperAutomationSettings;
  watchlist: string[];
  activeModel: ModelEntry;
  status: string;
  onChange: (settings: PaperAutomationSettings) => void;
  onToggle: (enabled: boolean) => void;
  onRunNow: () => void;
}

export function AutomationView({
  settings,
  watchlist,
  activeModel,
  status,
  onChange,
  onToggle,
  onRunNow,
}: AutomationViewProps) {
  const isLocalQwen = activeModel.backend === "ollama" && activeModel.family === "Qwen";

  const toggleSymbol = (symbol: string) => {
    const symbols = settings.symbols.includes(symbol)
      ? settings.symbols.filter((item) => item !== symbol)
      : [...settings.symbols, symbol];
    onChange({ ...settings, symbols });
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h2 className="text-base font-semibold text-[#F3F6FA]">Automated paper trading</h2>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Local Qwen may suggest at most one stock order per five-minute cycle. This feature only
            writes to the local paper ledger; it has no Robinhood or live-order connection.
          </p>
        </div>

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-100">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            Safety limits are enforced before every simulated order
          </div>
          <p className="mt-1 text-amber-100/80">
            Orders are limited to your allowlist and per-order cap. Automation halts for the day
            after the configured loss limit is reached. The Stop button disables new cycles.
          </p>
        </div>

        <section className="space-y-5 rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#F3F6FA]">Local model</h3>
              <p className="mt-1 text-xs text-[#98A2B3]">{activeModel.name}</p>
            </div>
            <span className="rounded border border-white/[0.1] px-2 py-1 text-[11px] text-[#98A2B3]">
              Ollama only
            </span>
          </div>
          {!isLocalQwen && (
            <p className="text-xs text-amber-300">
              Select a local Ollama Qwen model in Chat before starting automation.
            </p>
          )}

          <div>
            <div className="mb-2 text-xs font-medium text-[#CBD2DF]">Allowed stocks</div>
            {watchlist.length === 0 ? (
              <p className="text-xs text-[#667085]">Add stock symbols in Market Feeds first.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {watchlist.map((symbol) => {
                  const checked = settings.symbols.includes(symbol);
                  return (
                    <label
                      key={symbol}
                      className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs ${
                        checked
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                          : "border-white/[0.1] text-[#98A2B3]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSymbol(symbol)}
                        className="accent-emerald-500"
                      />
                      {symbol}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-[#98A2B3]">
              Maximum order value (USD)
              <input
                type="number"
                min="1"
                max="1000"
                step="1"
                value={settings.maxOrderUsd}
                onChange={(event) =>
                  onChange({
                    ...settings,
                    maxOrderUsd: Math.min(1000, Math.max(1, Number(event.target.value) || 1)),
                  })
                }
                className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-[#F3F6FA] outline-none focus:border-emerald-500/60"
              />
            </label>
            <label className="space-y-1 text-xs text-[#98A2B3]">
              Maximum daily portfolio loss (USD)
              <input
                type="number"
                min="1"
                max="5000"
                step="1"
                value={settings.maxDailyLossUsd}
                onChange={(event) =>
                  onChange({
                    ...settings,
                    maxDailyLossUsd: Math.min(5000, Math.max(1, Number(event.target.value) || 1)),
                  })
                }
                className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-[#F3F6FA] outline-none focus:border-emerald-500/60"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-4">
            {!settings.enabled ? (
              <button
                type="button"
                disabled={!isLocalQwen || settings.symbols.length === 0}
                onClick={() => onToggle(true)}
                className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#062118] hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Start paper automation
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onRunNow}
                  className="rounded-md border border-white/[0.12] px-4 py-2 text-xs font-medium text-[#CBD2DF] hover:bg-white/[0.05]"
                >
                  Run cycle now
                </button>
                <button
                  type="button"
                  onClick={() => onToggle(false)}
                  className="rounded-md border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20"
                >
                  Stop automation
                </button>
              </>
            )}
            <span className="flex items-center gap-1 text-xs text-[#98A2B3]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              {settings.enabled ? "Running while app is open" : "Stopped"}
            </span>
          </div>

          {status && (
            <p className="rounded-md bg-[#0B0D11] px-3 py-2 text-xs text-[#CBD2DF]">
              {status}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
