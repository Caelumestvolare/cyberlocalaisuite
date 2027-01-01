import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type {
  ConnectorConfig,
  MarketQuote,
  PaperPortfolio,
} from "../types/suite";
import { isStockSymbol } from "../lib/marketSymbols";

interface MarketsViewProps {
  quotes: Record<string, MarketQuote>;
  watchlist: string[];
  selectedSymbol: string;
  portfolio: PaperPortfolio;
  connectors: ConnectorConfig[];
  loading: boolean;
  feedError: string | null;
  autoRefresh: boolean;
  onRefresh: () => void;
  onToggleAutoRefresh: () => void;
  onSelectSymbol: (sym: string) => void;
  onAddTicker: (sym: string) => void;
  onRemoveTicker: (sym: string) => void;
  onPlaceOrder: (order: {
    symbol: string;
    side: "buy" | "sell";
    orderType: "market" | "limit";
    qty: number;
    limitPrice?: number;
  }) => { ok: boolean; error?: string };
  onUpdateConnector: (conn: ConnectorConfig) => void;
  onResetPortfolio: () => void;
}

function PriceChart({ quote }: { quote?: MarketQuote }) {
  if (!quote || quote.series.length < 2) {
    return (
      <div className="flex h-44 items-center justify-center rounded-md border border-white/[0.06] bg-[#0B0D11] text-xs text-[#667085]">
        No intraday chart points available yet. Click Refresh to pull live data.
      </div>
    );
  }

  const width = 640;
  const height = 160;
  const pad = 10;
  const prices = quote.series.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || 1;

  const coords = prices.map((price, idx) => {
    const x = pad + (idx / (prices.length - 1)) * (width - pad * 2);
    const y = height - pad - ((price - min) / span) * (height - pad * 2);
    return { x, y };
  });

  const linePath = coords
    .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${height - pad} L${coords[0].x.toFixed(1)},${height - pad} Z`;

  const positive = quote.change >= 0;
  const stroke = positive ? "#10b981" : "#ef4444";
  const gradId = positive ? "grad-up" : "grad-down";

  return (
    <div className="overflow-hidden rounded-md border border-white/[0.06] bg-[#0B0D11] p-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.24" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function MarketsView({
  quotes,
  watchlist,
  selectedSymbol,
  portfolio,
  connectors,
  loading,
  feedError,
  autoRefresh,
  onRefresh,
  onToggleAutoRefresh,
  onSelectSymbol,
  onAddTicker,
  onRemoveTicker,
  onPlaceOrder,
  onUpdateConnector,
  onResetPortfolio,
}: MarketsViewProps) {
  const [tab, setTab] = useState<"trading" | "connectors">("trading");
  const [newTicker, setNewTicker] = useState("");
  const [tickerError, setTickerError] = useState<string | null>(null);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [qty, setQty] = useState("10");
  const [limitPrice, setLimitPrice] = useState("");
  const [orderMessage, setOrderMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const selectedQuote = quotes[selectedSymbol];
  const parsedQty = Number(qty) || 0;
  const effectivePrice =
    orderType === "limit" && Number(limitPrice) > 0
      ? Number(limitPrice)
      : selectedQuote?.price ?? 0;
  const estTotal = parsedQty * effectivePrice;

  const equityValue = portfolio.positions.reduce((acc, pos) => {
    const px = quotes[pos.symbol]?.price ?? pos.avgCost;
    return acc + pos.shares * px;
  }, 0);
  const totalValue = portfolio.cash + equityValue;
  const totalPnl = totalValue - portfolio.startingCash;
  const totalPnlPct = portfolio.startingCash
    ? (totalPnl / portfolio.startingCash) * 100
    : 0;

  const handleAddTicker = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = newTicker.trim().toUpperCase();
    if (!sym) return;
    if (!isStockSymbol(sym)) {
      setTickerError("Enter a valid stock or ETF ticker symbol.");
      return;
    }
    onAddTicker(sym);
    setTickerError(null);
    setNewTicker("");
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onPlaceOrder({
      symbol: selectedSymbol,
      side,
      orderType,
      qty: parsedQty,
      limitPrice: orderType === "limit" ? Number(limitPrice) : undefined,
    });
    if (res.ok) {
      setOrderMessage({
        ok: true,
        text: `${side === "buy" ? "Bought" : "Sold"} ${parsedQty} ${selectedSymbol} in paper ledger.`,
      });
    } else {
      setOrderMessage({ ok: false, text: res.error || "Order rejected." });
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#11141B] p-1">
            <button
              type="button"
              onClick={() => setTab("trading")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                tab === "trading"
                  ? "bg-[#1D2330] text-[#F3F6FA]"
                  : "text-[#98A2B3] hover:text-[#E6E9EF]"
              }`}
            >
              Stock Paper Trading & Live Quotes
            </button>
            <button
              type="button"
              onClick={() => setTab("connectors")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                tab === "connectors"
                  ? "bg-[#1D2330] text-[#F3F6FA]"
                  : "text-[#98A2B3] hover:text-[#E6E9EF]"
              }`}
            >
              API Connectors ({connectors.filter((c) => c.enabled).length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                autoRefresh
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-white/[0.1] text-[#98A2B3] hover:text-[#E6E9EF]"
              }`}
            >
              Auto-Refresh: {autoRefresh ? "On (30s)" : "Off"}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-[#062118] hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Refresh Quotes</span>
            </button>
          </div>
        </div>

        {feedError && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            {feedError}
          </div>
        )}

        {tab === "trading" ? (
          <>
            {/* Portfolio Summary Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-4">
                <div className="text-xs text-[#667085]">Paper Account Equity</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F3F6FA]">
                  ${totalValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-4">
                <div className="text-xs text-[#667085]">Buying Power (Cash)</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F3F6FA]">
                  ${portfolio.cash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-4">
                <div className="text-xs text-[#667085]">Open Positions Value</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F3F6FA]">
                  ${equityValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-4">
                <div className="text-xs text-[#667085]">Total Return</div>
                <div
                  className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                    totalPnl >= 0 ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {totalPnl >= 0 ? "+" : "-"}$
                  {Math.abs(totalPnl).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  <span className="text-xs font-normal">
                    ({totalPnlPct >= 0 ? "+" : ""}
                    {totalPnlPct.toFixed(2)}%)
                  </span>
                </div>
              </div>
            </div>

            {/* Chart + Order Ticket Grid */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5 lg:col-span-2">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-[#667085]">
                      {selectedQuote?.exchange || "Live Feed"} ·{" "}
                      {selectedQuote?.shortName || selectedSymbol}
                    </div>
                    <div className="mt-1 flex items-baseline gap-3">
                      <span className="font-mono text-2xl font-semibold tabular-nums text-[#F3F6FA]">
                        {selectedSymbol}
                      </span>
                      <span className="font-mono text-2xl tabular-nums text-[#E6E9EF]">
                        {selectedQuote
                          ? `$${selectedQuote.price.toFixed(selectedQuote.price < 10 ? 4 : 2)}`
                          : "—"}
                      </span>
                      {selectedQuote && (
                        <span
                          className={`inline-flex items-center gap-0.5 font-mono text-xs tabular-nums ${
                            selectedQuote.change >= 0
                              ? "text-emerald-400"
                              : "text-red-400"
                          }`}
                        >
                          {selectedQuote.change >= 0 ? (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowDownRight className="h-3.5 w-3.5" />
                          )}
                          {selectedQuote.change >= 0 ? "+" : ""}
                          {selectedQuote.change.toFixed(2)} (
                          {selectedQuote.changePercent >= 0 ? "+" : ""}
                          {selectedQuote.changePercent.toFixed(2)}%)
                        </span>
                      )}
                    </div>
                  </div>
                  {selectedQuote && (
                    <div className="flex gap-5 text-xs tabular-nums">
                      <div>
                        <div className="text-[#667085]">Day High</div>
                        <div className="font-mono text-[#CBD2DF]">
                          ${selectedQuote.dayHigh.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#667085]">Day Low</div>
                        <div className="font-mono text-[#CBD2DF]">
                          ${selectedQuote.dayLow.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#667085]">Volume</div>
                        <div className="font-mono text-[#CBD2DF]">
                          {selectedQuote.volume.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <PriceChart quote={selectedQuote} />

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <form onSubmit={handleAddTicker} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newTicker}
                      onChange={(e) => setNewTicker(e.target.value)}
                      placeholder="Add stock (e.g. AMD)"
                      className="w-40 rounded-md border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-xs uppercase text-[#E6E9EF] outline-none focus:border-emerald-500/60"
                    />
                    <button
                      type="submit"
                      className="flex items-center gap-1 rounded-md border border-white/[0.1] px-2.5 py-1.5 text-xs text-[#E6E9EF] hover:bg-white/[0.05] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </button>
                  </form>
                  {tickerError && (
                    <span className="text-[11px] text-red-400">{tickerError}</span>
                  )}
                  <span className="text-[11px] text-[#667085]">
                    Source: Yahoo Finance public chart API via local proxy
                  </span>
                </div>
              </div>

              {/* Order Ticket */}
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#F3F6FA]">
                    Paper Order Ticket
                  </h3>
                  <span className="font-mono text-xs text-[#98A2B3]">
                    {selectedSymbol}
                  </span>
                </div>

                <form onSubmit={handleSubmitOrder} className="mt-4 space-y-3.5">
                  <div className="grid grid-cols-2 gap-1 rounded-md border border-white/[0.08] bg-[#0B0D11] p-1">
                    <button
                      type="button"
                      onClick={() => setSide("buy")}
                      className={`rounded py-1.5 text-xs font-semibold cursor-pointer ${
                        side === "buy"
                          ? "bg-emerald-500 text-[#062118]"
                          : "text-[#98A2B3]"
                      }`}
                    >
                      Buy
                    </button>
                    <button
                      type="button"
                      onClick={() => setSide("sell")}
                      className={`rounded py-1.5 text-xs font-semibold cursor-pointer ${
                        side === "sell"
                          ? "bg-red-500 text-white"
                          : "text-[#98A2B3]"
                      }`}
                    >
                      Sell
                    </button>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[#98A2B3]">
                      Order Type
                    </label>
                    <select
                      value={orderType}
                      onChange={(e) =>
                        setOrderType(e.target.value as "market" | "limit")
                      }
                      className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-xs text-[#F3F6FA] outline-none"
                    >
                      <option value="market">Market Order</option>
                      <option value="limit">Limit Order</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[#98A2B3]">
                      Shares / Units
                    </label>
                    <input
                      type="number"
                      min="0.0001"
                      step="any"
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-xs tabular-nums text-[#F3F6FA] outline-none focus:border-emerald-500/60"
                    />
                  </div>

                  {orderType === "limit" && (
                    <div>
                      <label className="mb-1 block text-xs text-[#98A2B3]">
                        Limit Price (USD)
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={limitPrice}
                        onChange={(e) => setLimitPrice(e.target.value)}
                        placeholder={selectedQuote ? selectedQuote.price.toFixed(2) : "0.00"}
                        className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 font-mono text-xs tabular-nums text-[#F3F6FA] outline-none focus:border-emerald-500/60"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5 border-t border-white/[0.08] pt-3 text-xs tabular-nums">
                    <div className="flex justify-between text-[#98A2B3]">
                      <span>Est. Price</span>
                      <span className="font-mono text-[#E6E9EF]">
                        ${effectivePrice.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#98A2B3]">
                      <span>Est. Total</span>
                      <span className="font-mono font-semibold text-[#F3F6FA]">
                        ${estTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={parsedQty <= 0 || effectivePrice <= 0}
                    className={`w-full rounded-md py-2 text-xs font-semibold transition-colors disabled:opacity-40 cursor-pointer ${
                      side === "buy"
                        ? "bg-emerald-500 text-[#062118] hover:bg-emerald-400"
                        : "bg-red-500 text-white hover:bg-red-400"
                    }`}
                  >
                    Place Paper {side === "buy" ? "Buy" : "Sell"} Order
                  </button>

                  {orderMessage && (
                    <p
                      className={`text-xs ${
                        orderMessage.ok ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {orderMessage.text}
                    </p>
                  )}
                </form>
              </div>
            </div>

            {/* Watchlist & Positions Tables */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
                <h3 className="mb-3 text-sm font-semibold text-[#F3F6FA]">
                  Watchlist
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#667085]">
                        <th className="py-2 font-medium">Symbol</th>
                        <th className="py-2 text-right font-medium">Price</th>
                        <th className="py-2 text-right font-medium">Day Change</th>
                        <th className="py-2 text-right font-medium" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {watchlist.map((sym) => {
                        const q = quotes[sym];
                        const active = sym === selectedSymbol;
                        return (
                          <tr
                            key={sym}
                            onClick={() => onSelectSymbol(sym)}
                            className={`cursor-pointer transition-colors ${
                              active ? "bg-white/[0.05]" : "hover:bg-white/[0.025]"
                            }`}
                          >
                            <td className="py-2.5 font-mono font-medium text-[#F3F6FA]">
                              {sym}
                            </td>
                            <td className="py-2.5 text-right font-mono tabular-nums text-[#E6E9EF]">
                              {q ? `$${q.price.toFixed(q.price < 10 ? 4 : 2)}` : "—"}
                            </td>
                            <td
                              className={`py-2.5 text-right font-mono tabular-nums ${
                                !q
                                  ? "text-[#667085]"
                                  : q.change >= 0
                                    ? "text-emerald-400"
                                    : "text-red-400"
                              }`}
                            >
                              {q
                                ? `${q.changePercent >= 0 ? "+" : ""}${q.changePercent.toFixed(2)}%`
                                : "—"}
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                aria-label={`Remove ${sym}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveTicker(sym);
                                }}
                                className="rounded p-1 text-[#667085] hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#F3F6FA]">
                    Paper Positions
                  </h3>
                  <button
                    type="button"
                    onClick={onResetPortfolio}
                    className="text-[11px] text-[#98A2B3] hover:text-[#E6E9EF] cursor-pointer"
                  >
                    Reset $100k Ledger
                  </button>
                </div>
                {portfolio.positions.length === 0 ? (
                  <p className="text-xs text-[#667085]">
                    No open paper positions yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/[0.08] text-[#667085]">
                          <th className="py-2 font-medium">Symbol</th>
                          <th className="py-2 text-right font-medium">Qty</th>
                          <th className="py-2 text-right font-medium">Avg Cost</th>
                          <th className="py-2 text-right font-medium">Unrealized</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {portfolio.positions.map((pos) => {
                          const mark = quotes[pos.symbol]?.price ?? pos.avgCost;
                          const pnl = (mark - pos.avgCost) * pos.shares;
                          return (
                            <tr
                              key={pos.symbol}
                              onClick={() => onSelectSymbol(pos.symbol)}
                              className="cursor-pointer hover:bg-white/[0.025]"
                            >
                              <td className="py-2.5 font-mono font-medium text-[#F3F6FA]">
                                {pos.symbol}
                              </td>
                              <td className="py-2.5 text-right font-mono tabular-nums text-[#CBD2DF]">
                                {pos.shares}
                              </td>
                              <td className="py-2.5 text-right font-mono tabular-nums text-[#CBD2DF]">
                                ${pos.avgCost.toFixed(2)}
                              </td>
                              <td
                                className={`py-2.5 text-right font-mono tabular-nums ${
                                  pnl >= 0 ? "text-emerald-400" : "text-red-400"
                                }`}
                              >
                                {pnl >= 0 ? "+" : "-"}${Math.abs(pnl).toFixed(2)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {connectors.map((conn) => (
              <div
                key={conn.id}
                className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-[#667085]">
                      {conn.accountLabel}
                    </div>
                    <h3 className="mt-0.5 text-sm font-semibold text-[#F3F6FA]">
                      {conn.name}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateConnector({ ...conn, enabled: !conn.enabled })
                    }
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      conn.enabled
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : "border-white/[0.1] text-[#98A2B3]"
                    }`}
                  >
                    {conn.enabled ? "Enabled" : "Disabled"}
                  </button>
                </div>
                <p className="mt-2 text-xs text-[#98A2B3]">{conn.notes}</p>
                <div className="mt-3 space-y-2">
                  <label className="block text-[11px] text-[#667085]">
                    Endpoint URL
                  </label>
                  <input
                    type="text"
                    value={conn.endpointUrl}
                    onChange={(e) =>
                      onUpdateConnector({ ...conn, endpointUrl: e.target.value })
                    }
                    className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-xs text-[#E6E9EF] outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
