import { useState } from "react";
import { Loader2, Play } from "lucide-react";
import type { BacktestResult, BacktestTrade } from "../types/suite";

interface BacktestViewProps {
  defaultSymbol: string;
  onApplyTrade: (trade: BacktestTrade) => { ok: boolean; error?: string };
}

function dateInputValue(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function BacktestView({ defaultSymbol, onApplyTrade }: BacktestViewProps) {
  const [symbol, setSymbol] = useState(defaultSymbol);
  const [endDate, setEndDate] = useState(() => dateInputValue(new Date()));
  const [startDate, setStartDate] = useState(() => {
    const date = new Date();
    date.setFullYear(date.getFullYear() - 1);
    return dateInputValue(date);
  });
  const [startingCash, setStartingCash] = useState("100000");
  const [fastPeriod, setFastPeriod] = useState("10");
  const [slowPeriod, setSlowPeriod] = useState("30");
  const [stake, setStake] = useState("10");
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [applyMessage, setApplyMessage] = useState<string | null>(null);

  const runBacktest = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setApplyMessage(null);
    setResult(null);
    try {
      const response = await fetch("/api/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: symbol.trim().toUpperCase(),
          startDate,
          endDate,
          startingCash: Number(startingCash),
          strategy: {
            name: "sma_crossover",
            fastPeriod: Number(fastPeriod),
            slowPeriod: Number(slowPeriod),
            stake: Number(stake),
          },
        }),
      });
      const payload = (await response.json()) as BacktestResult | { error?: string };
      if (!response.ok) {
        throw new Error(
          "error" in payload && payload.error
            ? payload.error
            : `Backtest failed (HTTP ${response.status}).`
        );
      }
      setResult(payload as BacktestResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Stock backtest failed.");
    } finally {
      setLoading(false);
    }
  };

  const applyTrade = (trade: BacktestTrade) => {
    const applied = onApplyTrade(trade);
    setApplyMessage(
      applied.ok
        ? `Applied ${trade.side} ${trade.qty} ${trade.symbol} to the paper ledger at the current quote.`
        : applied.error || "Could not apply this paper order."
    );
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h2 className="text-base font-semibold text-[#F3F6FA]">Local stock backtest</h2>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Historical Yahoo Finance daily bars run through Backtrader in a local Python process.
            Backtests are simulations and do not modify your paper portfolio.
          </p>
        </div>

        <form
          onSubmit={runBacktest}
          className="grid grid-cols-1 gap-4 rounded-lg border border-white/[0.08] bg-[#11141B] p-5 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className="space-y-1 text-xs text-[#98A2B3]">
            Stock symbol
            <input
              value={symbol}
              onChange={(event) => setSymbol(event.target.value.toUpperCase())}
              required
              maxLength={16}
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98A2B3]">
            Start date
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              required
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98A2B3]">
            End date
            <input
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              required
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98A2B3]">
            Starting cash (USD)
            <input
              type="number"
              min="0.01"
              step="any"
              value={startingCash}
              onChange={(event) => setStartingCash(event.target.value)}
              required
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98A2B3]">
            Strategy
            <select
              value="sma_crossover"
              disabled
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-[#F3F6FA] opacity-80"
            >
              <option value="sma_crossover">SMA crossover</option>
            </select>
          </label>
          <label className="space-y-1 text-xs text-[#98A2B3]">
            Fast SMA period
            <input
              type="number"
              min="2"
              max="200"
              value={fastPeriod}
              onChange={(event) => setFastPeriod(event.target.value)}
              required
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98A2B3]">
            Slow SMA period
            <input
              type="number"
              min="3"
              max="500"
              value={slowPeriod}
              onChange={(event) => setSlowPeriod(event.target.value)}
              required
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
          </label>
          <label className="space-y-1 text-xs text-[#98A2B3]">
            Shares per entry
            <input
              type="number"
              min="0.0001"
              step="any"
              value={stake}
              onChange={(event) => setStake(event.target.value)}
              required
              className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
          </label>
          <div className="flex items-end sm:col-span-2 lg:col-span-4">
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#062118] hover:bg-emerald-400 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {loading ? "Running locally..." : "Run backtest"}
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            {error}
          </div>
        )}

        {result && (
          <section className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Ending value" value={`$${result.endingValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
              <Metric label="Total return" value={`${result.returnPct >= 0 ? "+" : ""}${result.returnPct.toFixed(2)}%`} />
              <Metric label="Max drawdown" value={`${result.maxDrawdownPct.toFixed(2)}%`} />
              <Metric label="Executed orders" value={String(result.trades.length)} />
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
              <div className="mb-3 text-xs text-[#98A2B3]">
                {result.symbol} · {result.startDate} through {result.endDate} · SMA(
                {result.strategy.fastPeriod}/{result.strategy.slowPeriod}) ·{" "}
                {result.strategy.stake} shares per entry
              </div>
              {applyMessage && (
                <p className="mb-3 text-xs text-emerald-300">{applyMessage}</p>
              )}
              {result.trades.length === 0 ? (
                <p className="text-xs text-[#667085]">The strategy produced no executed orders in this date range.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#667085]">
                        <th className="py-2 font-medium">Date</th>
                        <th className="py-2 font-medium">Side</th>
                        <th className="py-2 text-right font-medium">Shares</th>
                        <th className="py-2 text-right font-medium">Fill price</th>
                        <th className="py-2 text-right font-medium">Value</th>
                        <th className="py-2 text-right font-medium">Paper action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {result.trades.map((trade, index) => (
                        <tr key={`${trade.date}-${trade.side}-${index}`}>
                          <td className="py-2.5 font-mono text-[#CBD2DF]">{trade.date}</td>
                          <td className={trade.side === "buy" ? "py-2.5 text-emerald-400" : "py-2.5 text-red-400"}>
                            {trade.side.toUpperCase()}
                          </td>
                          <td className="py-2.5 text-right font-mono text-[#CBD2DF]">{trade.qty}</td>
                          <td className="py-2.5 text-right font-mono text-[#CBD2DF]">${trade.price.toFixed(2)}</td>
                          <td className="py-2.5 text-right font-mono text-[#CBD2DF]">${trade.value.toFixed(2)}</td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => applyTrade(trade)}
                              className="rounded border border-white/[0.12] px-2 py-1 text-[11px] text-[#CBD2DF] hover:border-emerald-500/40 hover:text-emerald-300"
                            >
                              Apply as paper order
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-3 text-[11px] text-[#667085]">
                Applying a row creates a new simulated market order using the latest live quote, not the historical fill price.
              </p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-4">
      <div className="text-xs text-[#667085]">{label}</div>
      <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F3F6FA]">{value}</div>
    </div>
  );
}
