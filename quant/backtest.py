#!/usr/bin/env python3
import json
import math
import re
import sys
from datetime import date, datetime

import backtrader as bt


class JsonBarData(bt.feed.DataBase):
    params = (("dataname", None),)

    def start(self):
        super().start()
        self._bar_iterator = iter(self.p.dataname)

    def _load(self):
        try:
            bar = next(self._bar_iterator)
        except StopIteration:
            return False

        self.lines.datetime[0] = bt.date2num(
            datetime.strptime(bar["date"], "%Y-%m-%d")
        )
        self.lines.open[0] = bar["open"]
        self.lines.high[0] = bar["high"]
        self.lines.low[0] = bar["low"]
        self.lines.close[0] = bar["close"]
        self.lines.volume[0] = bar["volume"]
        self.lines.openinterest[0] = 0
        return True


class SmaCrossover(bt.Strategy):
    params = (("fast_period", 10), ("slow_period", 30), ("stake", 10))

    def __init__(self):
        fast = bt.indicators.SimpleMovingAverage(
            self.data.close, period=self.p.fast_period
        )
        slow = bt.indicators.SimpleMovingAverage(
            self.data.close, period=self.p.slow_period
        )
        self.crossover = bt.indicators.CrossOver(fast, slow)
        self.pending_order = None
        self.executions = []

    def next(self):
        if self.pending_order:
            return
        if not self.position and self.crossover[0] > 0:
            self.pending_order = self.buy(size=self.p.stake)
        elif self.position and self.crossover[0] < 0:
            self.pending_order = self.close()

    def notify_order(self, order):
        if order.status in (order.Submitted, order.Accepted, order.Partial):
            return
        if order.status == order.Completed:
            self.executions.append(
                {
                    "side": "buy" if order.isbuy() else "sell",
                    "date": bt.num2date(order.executed.dt).date().isoformat(),
                    "qty": abs(float(order.executed.size)),
                    "price": float(order.executed.price),
                    "value": abs(float(order.executed.value)),
                }
            )
        self.pending_order = None


def require_number(value, name, minimum, maximum):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{name} must be a number.")
    number = float(value)
    if not math.isfinite(number) or not minimum <= number <= maximum:
        raise ValueError(f"{name} is outside the allowed range.")
    return number


def validate(payload):
    symbol = payload.get("symbol")
    start_date = payload.get("startDate")
    end_date = payload.get("endDate")
    if not isinstance(symbol, str) or not re.fullmatch(r"[A-Z0-9.^=-]{1,16}", symbol.upper()):
        raise ValueError("Invalid stock symbol.")
    if symbol.upper().endswith(("-USD", "-USDT", "-USDC", "-EUR", "-BTC", "-ETH")):
        raise ValueError("Invalid stock symbol.")
    start = date.fromisoformat(start_date)
    end = date.fromisoformat(end_date)
    if start.isoformat() != start_date or end.isoformat() != end_date or start >= end or (end - start).days > 3660:
        raise ValueError("Invalid backtest date range.")
    if end > date.today():
        raise ValueError("Backtest end date cannot be in the future.")

    starting_cash = require_number(payload.get("startingCash"), "Starting cash", 0.01, 1_000_000_000)
    settings = payload.get("strategy")
    if not isinstance(settings, dict):
        raise ValueError("Strategy settings are required.")
    fast_period = require_number(settings.get("fastPeriod"), "Fast period", 2, 200)
    slow_period = require_number(settings.get("slowPeriod"), "Slow period", 3, 500)
    stake = require_number(settings.get("stake"), "Share size", 0.0001, 1_000_000)
    if not fast_period.is_integer() or not slow_period.is_integer() or slow_period <= fast_period:
        raise ValueError("Slow period must be an integer greater than the fast period.")

    bars = payload.get("bars")
    if not isinstance(bars, list) or len(bars) < int(slow_period) or len(bars) > 3000:
        raise ValueError("Not enough daily price bars for this strategy.")
    clean_bars = []
    previous_date = None
    for bar in bars:
        if not isinstance(bar, dict):
            raise ValueError("Invalid market history row.")
        bar_date = date.fromisoformat(bar.get("date", ""))
        if previous_date and bar_date <= previous_date:
            raise ValueError("Market history must be in ascending date order.")
        previous_date = bar_date
        prices = {
            field: require_number(bar.get(field), field, 0, 1_000_000_000)
            for field in ("open", "high", "low", "close")
        }
        volume = require_number(bar.get("volume", 0), "Volume", 0, 10**15)
        clean_bars.append(
            {"date": bar_date.isoformat(), **prices, "volume": volume}
        )
    return symbol.upper(), start_date, end_date, starting_cash, int(fast_period), int(slow_period), stake, clean_bars


def main():
    raw = sys.stdin.read()
    if len(raw) > 2_000_000:
        raise ValueError("Backtest input exceeded the size limit.")
    payload = json.loads(raw)
    symbol, start_date, end_date, starting_cash, fast, slow, stake, bars = validate(payload)

    cerebro = bt.Cerebro(stdstats=False)
    cerebro.adddata(JsonBarData(dataname=bars))
    cerebro.addstrategy(
        SmaCrossover,
        fast_period=fast,
        slow_period=slow,
        stake=stake,
    )
    cerebro.broker.setcash(starting_cash)
    cerebro.addanalyzer(bt.analyzers.DrawDown, _name="drawdown")

    strategy = cerebro.run()[0]
    ending_value = float(cerebro.broker.getvalue())
    drawdown = strategy.analyzers.drawdown.get_analysis()
    max_drawdown_pct = float(drawdown.get("max", {}).get("drawdown", 0.0))
    result = {
        "symbol": symbol,
        "startDate": start_date,
        "endDate": end_date,
        "startingCash": starting_cash,
        "endingValue": ending_value,
        "returnPct": ((ending_value - starting_cash) / starting_cash) * 100,
        "maxDrawdownPct": max_drawdown_pct,
        "strategy": {
            "name": "sma_crossover",
            "fastPeriod": fast,
            "slowPeriod": slow,
            "stake": stake,
        },
        "trades": [
            {"symbol": symbol, **execution} for execution in strategy.executions
        ],
    }
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    main()
