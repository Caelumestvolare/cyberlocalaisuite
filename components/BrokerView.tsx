import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";

interface BrokerStatus {
  armed: boolean;
  emergency_stopped: boolean;
  stop_reason: string | null;
  live_trading_configured: boolean;
  limits: {
    max_order_usd: number;
    max_option_order_usd: number;
    daily_loss_usd: number;
    max_options_premium_usd: number;
    max_stock_exposure_usd: number;
    max_stock_per_symbol_usd: number;
    max_combined_exposure_usd: number;
    minimum_cash_reserve_usd: number;
    max_option_contracts_per_order: number;
    max_short_exposure_usd: number;
    short_sales_supported: boolean;
    option_open_interest_min: number;
    option_volume_min: number;
    option_spread_max_percent: number;
    allowed_symbols: string[];
  };
  active_orders_count: number;
  cycle_in_progress: boolean;
  last_cycle: {
    at: string;
    status: string;
    message: string;
    order?: {
      symbol: string;
      type: string;
      side?: string;
      quantity: number;
      limit_price: number;
      state: string;
    };
  } | null;
}

interface AccountCheck {
  connected: boolean;
  account_equity_usd: number;
  buying_power_usd: number;
  stock_position_count: number;
}

export function BrokerView() {
  const [status, setStatus] = useState<BrokerStatus | null>(null);
  const [account, setAccount] = useState<AccountCheck | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/broker/status", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Broker executor is unavailable.");
      setStatus(body as BrokerStatus);
      setError("");
    } catch (requestError) {
      setStatus(null);
      setError(requestError instanceof Error ? requestError.message : "Broker executor unavailable.");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const updateControl = async (control: "arm" | "stop") => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/broker/${control}`, {
        method: "POST",
        headers: control === "arm" ? { "Content-Type": "application/json" } : undefined,
        body: control === "arm" ? JSON.stringify({ reconciled: confirmed }) : undefined,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Broker control request failed.");
      setConfirmed(false);
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Broker control request failed.");
    } finally {
      setBusy(false);
    }
  };

  const testReadOnlyConnection = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/broker/account", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Read-only broker check failed.");
      setAccount(body as AccountCheck);
    } catch (requestError) {
      setAccount(null);
      setError(requestError instanceof Error ? requestError.message : "Read-only broker check failed.");
    } finally {
      setBusy(false);
    }
  };

  const isArmed = Boolean(status?.armed && !status.emergency_stopped);

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h2 className="text-base font-semibold text-[#F3F6FA]">Robinhood automation</h2>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Server-side scheduled execution using the configured Qwen service. Credentials remain
            in Google Secret Manager and are never sent to this browser.
          </p>
        </div>

        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-100">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            Live orders can lose money; guardrails do not guarantee a safe outcome
          </div>
          <p className="mt-1 text-red-100/80">
            This uses the third-party robin_stocks wrapper, not an official Robinhood SDK. Start
            disabled, verify account state and broker responses, and use the stop control if anything
            looks wrong.
          </p>
        </div>

        <section className="space-y-5 rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#F3F6FA]">Executor status</h3>
              <p className="mt-1 text-xs text-[#98A2B3]">
                {!status
                  ? "Not connected"
                  : isArmed
                    ? "Armed — scheduled cycles may submit live limit orders"
                    : status.stop_reason || "Stopped"}
              </p>
            </div>
            <span className="rounded border border-white/[0.1] px-2 py-1 text-[11px] text-[#98A2B3]">
              {status?.live_trading_configured ? "Live execution configured" : "Execution disabled"}
            </span>
          </div>

          {status && (
            <>
              <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void testReadOnlyConnection()}
                  className="rounded-md border border-white/[0.12] px-4 py-2 text-xs font-medium text-[#CBD2DF] hover:bg-white/[0.05] disabled:opacity-50"
                >
                  {busy ? "Checking..." : "Test Robinhood (read-only)"}
                </button>
                {account && (
                  <span className="text-xs text-[#98A2B3]">
                    Connected · Equity ${account.account_equity_usd.toFixed(2)} · Buying power $
                    {account.buying_power_usd.toFixed(2)} · {account.stock_position_count} stock positions
                  </span>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-white/[0.08] p-3 text-xs text-[#CBD2DF]">
                  <div className="font-medium">Hard limits</div>
                  <p className="mt-1 text-[11px] text-[#667085]">
                    Stock / per ticker / options / combined caps are also limited to 50% / 15% /
                    25% / 75% of equity; keep 25% cash. The tighter cap applies.
                  </p>
                  <ul className="mt-2 space-y-1 text-[#98A2B3]">
                    <li>${status.limits.max_order_usd} maximum order</li>
                    <li>${status.limits.max_option_order_usd} maximum option premium per order, up to {status.limits.max_option_contracts_per_order} contracts</li>
                    <li>${status.limits.daily_loss_usd} daily loss stop</li>
                    <li>${status.limits.max_stock_exposure_usd} total long stock / ${status.limits.max_stock_per_symbol_usd} per ticker</li>
                    <li>${status.limits.max_options_premium_usd} total option premium at risk</li>
                    <li>${status.limits.max_combined_exposure_usd} combined exposure; keep at least ${status.limits.minimum_cash_reserve_usd} cash</li>
                    <li>Options: OI ≥ {status.limits.option_open_interest_min}, volume ≥ {status.limits.option_volume_min}</li>
                    <li>Option spread ≤ {status.limits.option_spread_max_percent}% of mark</li>
                    <li>Stocks: {status.limits.allowed_symbols.join(", ")}</li>
                    <li>Short sales: not supported by this adapter</li>
                  </ul>
                </div>
                <div className="rounded-md border border-white/[0.08] p-3 text-xs text-[#CBD2DF]">
                  <div className="font-medium">Latest cycle</div>
                  {status.last_cycle ? (
                    <div className="mt-2 space-y-1 text-[#98A2B3]">
                      <div>{new Date(status.last_cycle.at).toLocaleString()}</div>
                      <div>{status.last_cycle.status}: {status.last_cycle.message}</div>
                      {status.last_cycle.order && (
                        <div>
                          {status.last_cycle.order.type} {status.last_cycle.order.symbol} ·{" "}
                          {status.last_cycle.order.quantity} @ ${status.last_cycle.order.limit_price} ·{" "}
                          {status.last_cycle.order.state}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-[#667085]">No cycles recorded yet.</p>
                  )}
                </div>
              </div>

              {isArmed ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void updateControl("stop")}
                  className="rounded-md border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                >
                  {busy ? "Stopping..." : "Emergency stop"}
                </button>
              ) : (
                <div className="space-y-3 border-t border-white/[0.08] pt-4">
                  <label className="flex items-start gap-2 text-xs text-[#CBD2DF]">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(event) => setConfirmed(event.target.checked)}
                      className="mt-0.5 accent-red-500"
                    />
                    I checked Robinhood for open orders/fills and understand this arms automated
                    live orders, including eligible extended sessions; the model can make incorrect
                    decisions.
                  </label>
                  <button
                    type="button"
                    disabled={busy || !confirmed || !status.live_trading_configured}
                    onClick={() => void updateControl("arm")}
                    className="rounded-md bg-red-500 px-4 py-2 text-xs font-semibold text-white hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busy ? "Arming..." : "Arm live automation"}
                  </button>
                </div>
              )}
              {!isArmed && (
                <button
                  type="button"
                  disabled={
                    busy ||
                    (status.emergency_stopped &&
                      status.active_orders_count === 0 &&
                      !status.cycle_in_progress)
                  }
                  onClick={() => void updateControl("stop")}
                  className="rounded-md border border-red-500/40 px-4 py-2 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy ? "Stopping..." : "Keep stopped / cancel tracked orders"}
                </button>
              )}
            </>
          )}

          {!status && (
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded-md border border-white/[0.12] px-4 py-2 text-xs font-medium text-[#CBD2DF] hover:bg-white/[0.05]"
            >
              Retry connection
            </button>
          )}

          {error && (
            <p className="rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {error}
            </p>
          )}
          <p className="flex items-center gap-1 border-t border-white/[0.08] pt-4 text-[11px] text-[#98A2B3]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Persistent stop state; loss is checked each scheduled cycle and halts new orders (it
            does not liquidate positions); options orders are limit-only and canceled after 60
            seconds when cancellation is confirmed.
          </p>
        </section>
      </div>
    </div>
  );
}
