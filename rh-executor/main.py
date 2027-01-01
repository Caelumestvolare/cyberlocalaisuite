import datetime as dt
import json
import logging
import math
import os
import threading
import time
import uuid
from zoneinfo import ZoneInfo

import google.auth.transport.requests
import google.oauth2.id_token
import requests
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from risk import (
    MAX_DAILY_LOSS_USD,
    MAX_OPTIONS_PREMIUM_USD,
    MAX_ORDER_USD,
    MAX_OPTION_ORDER_USD,
    MAX_SHORT_EXPOSURE_USD,
    MAX_COMBINED_EXPOSURE_USD,
    MIN_CASH_RESERVE_USD,
    MAX_OPTION_CONTRACTS_PER_ORDER,
    MAX_STOCK_EXPOSURE_USD,
    MAX_STOCK_POSITION_USD,
    WATCHLIST,
    finite_number,
    option_contract_count,
    option_premium_from_positions,
    portfolio_loss_exceeded,
    stock_buy_budget,
    stock_exposure,
    validate_decision,
    validate_option_quote,
)
from state import StateConflict, get_state_store, update_state


logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("rh-executor")
app = FastAPI(title="Guarded Robinhood Executor")
STATE_LOCK = threading.Lock()
EASTERN = ZoneInfo("America/New_York")

OLLAMA_URL = os.getenv("OLLAMA_URL", "").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "huihui_ai/qwen3.5-abliterated:4b")
LIVE_TRADING_ENABLED = os.getenv("LIVE_TRADING_ENABLED", "false").lower() == "true"
TOKEN_DIRECTORY = os.getenv("RH_TOKEN_DIRECTORY", "/mnt/rh-tokens")
ORDER_WAIT_SECONDS = 60


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: str
    symbol: str
    usd_amount: float = Field(ge=0, le=MAX_OPTION_ORDER_USD, allow_inf_nan=False)
    rationale: str = Field(default="", max_length=500)
    expiration_date: str | None = None
    strike: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    option_type: str | None = None


class ArmRequest(BaseModel):
    reconciled: bool = False


def _store():
    return get_state_store()


def _live_configured():
    required = ("RH_USERNAME", "RH_PASSWORD", "RH_TOTP_SECRET", "BROKER_STATE_BUCKET")
    return LIVE_TRADING_ENABLED and bool(OLLAMA_URL) and all(os.getenv(key) for key in required)


def _robinstocks():
    import robin_stocks.robinhood as rh

    return rh


def _as_dict(value):
    if isinstance(value, dict):
        return value
    if isinstance(value, list) and value and isinstance(value[0], dict):
        return value[0]
    return {}


def _float_field(data, *keys):
    if not isinstance(data, dict):
        return None
    for key in keys:
        value = data.get(key)
        if value is not None:
            try:
                number = float(value)
                if math.isfinite(number):
                    return number
            except (TypeError, ValueError):
                continue
    return None


def _rh_login(rh):
    username = os.environ.get("RH_USERNAME")
    password = os.environ.get("RH_PASSWORD")
    totp_secret = os.environ.get("RH_TOTP_SECRET")
    if not username or not password or not totp_secret:
        raise RuntimeError("Robinhood credentials are not configured in Secret Manager.")

    import pyotp

    os.makedirs(TOKEN_DIRECTORY, mode=0o700, exist_ok=True)
    login_result = rh.login(
        username=username,
        password=password,
        mfa_code=pyotp.TOTP(totp_secret).now(),
        store_session=True,
        pickle_path=TOKEN_DIRECTORY,
    )
    if not isinstance(login_result, dict) or not login_result.get("access_token"):
        raise RuntimeError("Robinhood login did not return a valid session.")
    return login_result


def _portfolio_snapshot(rh):
    profile = rh.profiles.load_account_profile()
    portfolio = rh.profiles.load_portfolio_profile()
    equity = _float_field(portfolio, "equity", "extended_hours_equity")
    cash = _float_field(profile, "cash")
    buying_power = _float_field(profile, "buying_power")
    holdings = rh.build_holdings()
    if (
        equity is None
        or equity <= 0
        or cash is None
        or cash < 0
        or buying_power is None
        or buying_power < 0
    ):
        raise RuntimeError("Account equity, cash, or buying power could not be verified.")
    if not isinstance(holdings, dict):
        raise RuntimeError("Stock positions could not be verified.")
    return {
        "equity": equity,
        "cash": cash,
        "buying_power": buying_power,
        "holdings": holdings,
    }


def _market_context(rh, portfolio):
    watchlist_data = {}
    for symbol in sorted(WATCHLIST):
        bars = rh.stocks.get_stock_historicals(
            symbol, interval="5minute", span="day", bounds="extended"
        )
        if not isinstance(bars, list) or not bars:
            raise RuntimeError(f"No recent market bars for {symbol}; cycle stopped.")
        recent = bars[-6:]
        latest_time = recent[-1].get("begins_at") if isinstance(recent[-1], dict) else None
        if not isinstance(latest_time, str):
            raise RuntimeError(f"Latest market bar timestamp is missing for {symbol}.")
        try:
            bar_time = dt.datetime.fromisoformat(latest_time.replace("Z", "+00:00"))
            if bar_time.tzinfo is None:
                bar_time = bar_time.replace(tzinfo=dt.timezone.utc)
        except ValueError as error:
            raise RuntimeError(f"Latest market bar timestamp is invalid for {symbol}.") from error
        if (
            dt.datetime.now(dt.timezone.utc) - bar_time.astimezone(dt.timezone.utc)
        ).total_seconds() > 1200:
            raise RuntimeError(f"Recent market data is stale for {symbol}.")
        closes = [_float_field(bar, "close_price") for bar in recent]
        volumes = [_float_field(bar, "volume") for bar in recent]
        if any(value is None or value <= 0 for value in closes):
            raise RuntimeError(f"Invalid recent prices for {symbol}; cycle stopped.")
        if any(value is None or value < 0 for value in volumes):
            raise RuntimeError(f"Invalid recent volume for {symbol}; cycle stopped.")
        quote = _as_dict(rh.stocks.get_quotes(symbol))
        watchlist_data[symbol] = {
            "latest_price": closes[-1],
            "last_30m_5m_closes": closes,
            "last_30m_5m_volumes": volumes,
            "bid": _float_field(quote, "bid_price"),
            "ask": _float_field(quote, "ask_price"),
        }

    option_positions = rh.options.get_open_option_positions()
    open_premium = option_premium_from_positions(option_positions)
    stock_total, _ = stock_exposure(portfolio["holdings"])
    open_orders = rh.orders.get_all_open_stock_orders() or []
    open_option_orders = rh.orders.get_all_open_option_orders() or []
    return {
        "timestamp_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "buying_power_usd": portfolio["buying_power"],
        "account_equity_usd": portfolio["equity"],
        "current_stock_holdings": portfolio["holdings"],
        "open_option_premium_usd": open_premium,
        "stock_exposure_usd": stock_total,
        "cash_usd": portfolio["cash"],
        "watchlist_data": watchlist_data,
        "open_stock_order_count": len(open_orders),
        "open_option_order_count": len(open_option_orders),
        "trading_sessions": "Use only sessions supported by the broker for each instrument.",
    }


def _ask_model(context):
    if not OLLAMA_URL:
        raise RuntimeError("OLLAMA_URL is not configured.")
    schema = Decision.model_json_schema()
    schema["properties"]["action"]["enum"] = [
        "HOLD",
        "BUY_STOCK",
        "SELL_STOCK",
        "BUY_OPTION",
    ]
    schema["properties"]["symbol"]["enum"] = sorted(WATCHLIST)
    request = google.auth.transport.requests.Request()
    token = google.oauth2.id_token.fetch_id_token(request, OLLAMA_URL)
    response = requests.post(
        f"{OLLAMA_URL}/api/chat",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "model": OLLAMA_MODEL,
            "stream": False,
            "think": False,
            "options": {"temperature": 0.2},
            "format": schema,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "Analyze only the supplied account and recent 5-minute market "
                        "data. You may HOLD, buy or sell long stock positions, or buy "
                        "to open a long call/put option. Never short stocks or options. "
                        "Choose one symbol from the allowlist. Request no more than "
                        "$50 for stock orders and $500 for an option order. For options, "
                        "specify expiration_date, strike, and option_type. Return JSON only. The server enforces "
                        "all risk limits independently; do not claim an order was placed."
                    ),
                },
                {"role": "user", "content": json.dumps(context, separators=(",", ":"))},
            ],
        },
        timeout=90,
    )
    response.raise_for_status()
    raw = response.json().get("message", {}).get("content")
    parsed = Decision.model_validate_json(raw)
    return validate_decision(parsed.model_dump())


def _order_id(result):
    if isinstance(result, dict):
        return result.get("id") or result.get("order_id")
    return None


def _order_state(result):
    if isinstance(result, dict):
        return str(result.get("state", "")).lower()
    return ""


def _track_order(state, order_id, order_type):
    if not order_id:
        return
    state["active_orders"] = [
        item
        for item in state.get("active_orders", [])
        if item.get("id") != order_id
    ]
    state["active_orders"].append({"id": order_id, "type": order_type})


def _cancel_expired_order(rh, order_id, order_type):
    terminal = {"filled", "cancelled", "canceled", "rejected", "failed", "voided"}
    deadline = time.monotonic() + ORDER_WAIT_SECONDS
    while time.monotonic() < deadline:
        try:
            details = (
                rh.orders.get_option_order_info(order_id)
                if order_type == "option"
                else rh.orders.get_stock_order_info(order_id)
            )
        except Exception:
            time.sleep(2)
            continue
        status = _order_state(details)
        if status in terminal:
            return status
        time.sleep(2)
    return _cancel_order_now(rh, order_id, order_type)


def _cancel_order_now(rh, order_id, order_type):
    terminal = {"filled", "cancelled", "canceled", "rejected", "failed", "voided"}
    try:
        if order_type == "option":
            rh.orders.cancel_option_order(order_id)
        else:
            rh.orders.cancel_stock_order(order_id)
        details = (
            rh.orders.get_option_order_info(order_id)
            if order_type == "option"
            else rh.orders.get_stock_order_info(order_id)
        )
    except Exception:
        return "cancellation_unconfirmed"
    status = _order_state(details)
    if status in terminal:
        return status
    return "cancellation_unconfirmed"


def _stock_order(rh, decision, portfolio, submission_started):
    symbol = decision["symbol"]
    quote = _as_dict(rh.stocks.get_quotes(symbol))
    bid = _float_field(quote, "bid_price")
    ask = _float_field(quote, "ask_price")
    if bid is None or ask is None or bid <= 0 or ask < bid:
        raise RuntimeError("A valid current stock bid/ask is required.")
    mid = (bid + ask) / 2
    holdings = portfolio["holdings"]
    holding = holdings.get(symbol, {})
    if decision["action"] == "BUY_STOCK":
        limit_price = min(ask, mid + 0.01)
        open_options = option_premium_from_positions(rh.options.get_open_option_positions())
        budget = stock_buy_budget(
            decision["usd_amount"],
            limit_price,
            portfolio["equity"],
            portfolio["cash"],
            portfolio["buying_power"],
            holdings,
            symbol,
            open_options,
        )
        quantity = math.floor(budget / limit_price)
        if quantity < 1:
            raise RuntimeError("Order is below one whole share at the current limit price.")
        side = "buy"
    else:
        shares = _float_field(holding, "quantity")
        equity = _float_field(holding, "equity")
        if shares is None or shares <= 0 or equity is None or equity <= 0:
            raise RuntimeError("Sell rejected: no verified long position exists.")
        limit_price = max(bid, mid - 0.01)
        quantity = min(math.floor(decision["usd_amount"] / limit_price), math.floor(shares))
        if quantity < 1:
            raise RuntimeError("Sell order is below one whole share.")
        side = "sell"

    submission_started[0] = True
    result = rh.orders.order(
        symbol,
        quantity,
        side,
        limitPrice=round(limit_price, 2),
        timeInForce="gfd",
        extendedHours=True,
        market_hours="all_day_hours",
    )
    order_id = _order_id(result)
    if not order_id:
        raise RuntimeError("Broker did not return an order ID; outcome must be checked.")
    return {
        "id": str(order_id),
        "type": "stock",
        "symbol": symbol,
        "side": side,
        "quantity": quantity,
        "limit_price": round(limit_price, 2),
        "state": _order_state(result) or "submitted",
    }


def _option_order(rh, decision, context, committed_premium, submission_started):
    if context["open_stock_order_count"] or context["open_option_order_count"]:
        raise RuntimeError("New option order blocked while another order is open.")
    quote = _as_dict(
        rh.options.get_option_market_data(
            decision["symbol"],
            decision["expiration_date"],
            str(decision["strike"]),
            decision["option_type"],
        )
    )
    checked = validate_option_quote(quote)
    current_positions = rh.options.get_open_option_positions()
    current_open_premium = option_premium_from_positions(current_positions)
    quantity = option_contract_count(
        min(decision["usd_amount"], context["buying_power_usd"]),
        max(context["open_option_premium_usd"], current_open_premium, committed_premium),
        checked["limit_price"],
        equity=context["account_equity_usd"],
        stock_value_usd=context["stock_exposure_usd"],
        cash=context["cash_usd"],
        buying_power=context["buying_power_usd"],
        committed_premium_usd=committed_premium,
    )
    if quantity < 1:
        raise RuntimeError(
            "Option rejected: one contract would exceed the order, portfolio, cash-reserve, or options-exposure limit."
        )
    submission_started[0] = True
    result = rh.orders.order_buy_option_limit(
        positionEffect="open",
        creditOrDebit="debit",
        price=checked["limit_price"],
        symbol=decision["symbol"],
        quantity=quantity,
        expirationDate=decision["expiration_date"],
        strike=decision["strike"],
        optionType=decision["option_type"],
        timeInForce="gfd",
    )
    order_id = _order_id(result)
    if not order_id:
        raise RuntimeError("Broker did not return an option order ID; outcome must be checked.")
    return {
        "id": str(order_id),
        "type": "option",
        "symbol": decision["symbol"],
        "option_type": decision["option_type"],
        "expiration_date": decision["expiration_date"],
        "strike": decision["strike"],
        "quantity": quantity,
        "limit_price": checked["limit_price"],
        "state": _order_state(result) or "submitted",
        "premium_usd": round(quantity * checked["limit_price"] * 100, 2),
    }


def _current_day():
    return dt.datetime.now(EASTERN).date().isoformat()


def _scheduler_tick_id(request):
    scheduled = request.headers.get("x-cloudscheduler-scheduletime")
    job = request.headers.get("x-cloudscheduler-jobname", "manual")
    if scheduled:
        return f"{job}:{scheduled}"
    return f"manual:{uuid.uuid4()}"


def _claim_tick(store, tick_id):
    claimed = False

    def mutate(state):
        nonlocal claimed
        claimed = False
        processed = state.setdefault("processed_ticks", {})
        if not state.get("armed") or state.get("emergency_stopped"):
            return state
        if tick_id in processed or state.get("active_tick"):
            return state
        processed[tick_id] = "claimed"
        state["active_tick"] = tick_id
        state["active_tick_started_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
        state["processed_ticks"] = dict(list(processed.items())[-500:])
        claimed = True
        return state

    update_state(store, mutate)
    return claimed


def _finish_tick(store, tick_id, result, failed=False):
    def mutate(state):
        if state.get("active_tick") == tick_id:
            state["active_tick"] = None
            state["active_tick_started_at"] = None
        processed = state.setdefault("processed_ticks", {})
        processed[tick_id] = "failed" if failed else "completed"
        state["processed_ticks"] = dict(list(processed.items())[-500:])
        state["last_cycle"] = {
            "at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "status": result.get("status", "unknown"),
            "message": str(result.get("message", ""))[:240],
            "order": result.get("order"),
        }
        return state

    update_state(store, mutate)


def _cancel_tracked_orders(rh, state):
    remaining = []
    for order in state.get("active_orders", []):
        try:
            result = _cancel_order_now(rh, order["id"], order["type"])
            if result == "cancellation_unconfirmed":
                remaining.append(order)
        except Exception:
            logger.exception("Could not cancel a tracked broker order.")
            remaining.append(order)
    return remaining


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/status")
def status():
    try:
        state, _ = _store().read()
    except Exception as error:
        logger.exception("Broker state unavailable.")
        raise HTTPException(status_code=503, detail="Broker state is unavailable.") from error
    return {
        "armed": bool(state.get("armed")),
        "emergency_stopped": bool(state.get("emergency_stopped")),
        "stop_reason": state.get("stop_reason"),
        "live_trading_configured": _live_configured(),
        "limits": {
            "max_order_usd": MAX_ORDER_USD,
            "max_option_order_usd": MAX_OPTION_ORDER_USD,
            "daily_loss_usd": MAX_DAILY_LOSS_USD,
            "max_options_premium_usd": MAX_OPTIONS_PREMIUM_USD,
            "max_stock_exposure_usd": MAX_STOCK_EXPOSURE_USD,
            "max_stock_per_symbol_usd": MAX_STOCK_POSITION_USD,
            "max_combined_exposure_usd": MAX_COMBINED_EXPOSURE_USD,
            "minimum_cash_reserve_usd": MIN_CASH_RESERVE_USD,
            "max_option_contracts_per_order": MAX_OPTION_CONTRACTS_PER_ORDER,
            "max_short_exposure_usd": MAX_SHORT_EXPOSURE_USD,
            "short_sales_supported": False,
            "option_open_interest_min": 500,
            "option_volume_min": 100,
            "option_spread_max_percent": 10,
            "allowed_symbols": sorted(WATCHLIST),
        },
        "last_cycle": state.get("last_cycle"),
        "active_orders_count": len(state.get("active_orders", [])),
        "cycle_in_progress": bool(state.get("active_tick")),
    }


@app.get("/account")
def read_only_account_check():
    if not all(os.getenv(key) for key in ("RH_USERNAME", "RH_PASSWORD", "RH_TOTP_SECRET")):
        raise HTTPException(status_code=503, detail="Robinhood secrets are not configured.")
    try:
        rh = _robinstocks()
        _rh_login(rh)
        portfolio = _portfolio_snapshot(rh)
    except Exception as error:
        logger.exception("Read-only broker account check failed.")
        raise HTTPException(status_code=502, detail="Robinhood read-only check failed.") from error
    return {
        "connected": True,
        "account_equity_usd": round(portfolio["equity"], 2),
        "buying_power_usd": round(portfolio["buying_power"], 2),
        "stock_position_count": len(portfolio["holdings"]),
    }


@app.post("/control/arm")
def arm(payload: ArmRequest):
    if not _live_configured():
        raise HTTPException(
            status_code=409,
            detail="Live execution is disabled or required server configuration is missing.",
        )
    try:
        def mutate(state):
            if state.get("active_orders") or state.get("active_tick"):
                raise StateConflict("Tracked orders must be reconciled before arming.")
            if (
                state.get("day") == _current_day()
                and str(state.get("stop_reason", "")).startswith("Daily loss limit reached")
            ):
                raise StateConflict("Daily loss stop remains active until the next trading day.")
            if (
                str(state.get("stop_reason", "")).startswith("Order outcome may be ambiguous")
                and not payload.reconciled
            ):
                raise StateConflict(
                    "Check Robinhood orders and fills, then explicitly confirm reconciliation before re-arming."
                )
            state["armed"] = True
            state["emergency_stopped"] = False
            state["stop_reason"] = None
            return state

        updated = update_state(_store(), mutate)
    except Exception as error:
        logger.exception("Could not arm the executor.")
        if isinstance(error, StateConflict):
            raise HTTPException(status_code=409, detail=str(error)) from error
        raise HTTPException(status_code=503, detail="Could not arm the executor.") from error
    return {"armed": updated["armed"], "emergency_stopped": updated["emergency_stopped"]}


@app.post("/control/stop")
def stop():
    try:
        store = _store()

        def mutate(state):
            state["armed"] = False
            state["emergency_stopped"] = True
            state["stop_reason"] = "Operator emergency stop"
            return state

        updated = update_state(store, mutate)
        if updated.get("active_orders"):
            rh = _robinstocks()
            _rh_login(rh)
            remaining = _cancel_tracked_orders(rh, updated)
            remaining_ids = {item["id"] for item in remaining}

            def persist_cancel_state(current):
                current["active_orders"] = [
                    item
                    for item in current.get("active_orders", [])
                    if item.get("id") in remaining_ids
                ]
                return current

            update_state(store, persist_cancel_state)
    except Exception as error:
        logger.exception("Emergency stop was recorded but order cancellation may be incomplete.")
        raise HTTPException(
            status_code=503,
            detail="Stop was recorded; check broker open orders manually because cancellation could not be confirmed.",
        ) from error
    return {"armed": False, "emergency_stopped": True}


@app.post("/tick")
def run_trade_cycle(request: Request):
    if not _live_configured():
        return {"status": "disabled", "message": "Live execution is disabled."}
    store = _store()
    tick_id = _scheduler_tick_id(request)
    submission_started = [False]
    with STATE_LOCK:
        if not _claim_tick(store, tick_id):
            return {"status": "skipped", "message": "Executor is stopped or this tick was already claimed."}

    try:
        rh = _robinstocks()
        _rh_login(rh)
        portfolio = _portfolio_snapshot(rh)
        day = _current_day()
        state, _ = store.read()
        if state.get("day") != day or state.get("day_start_equity") is None:
            def reset_day(current):
                if current.get("day") != day or current.get("day_start_equity") is None:
                    current["day"] = day
                    current["day_start_equity"] = portfolio["equity"]
                    current["daily_option_spend_usd"] = 0.0
                return current

            state = update_state(store, reset_day)
        if portfolio_loss_exceeded(state["day_start_equity"], portfolio["equity"]):
            def stop_for_loss(current):
                current["armed"] = False
                current["emergency_stopped"] = True
                current["stop_reason"] = (
                    f"Daily loss limit reached ({MAX_DAILY_LOSS_USD:.0f} USD)."
                )
                current["active_orders"] = _cancel_tracked_orders(rh, current)
                return current

            state = update_state(store, stop_for_loss)
            result = {"status": "halted", "message": state["stop_reason"]}
            _finish_tick(store, tick_id, result, failed=True)
            return result
        if state.get("active_orders"):
            result = {
                "status": "skipped",
                "message": "A previously tracked order is still unresolved.",
            }
            _finish_tick(store, tick_id, result)
            return result

        context = _market_context(rh, portfolio)
        decision = validate_decision(_ask_model(context))
        if decision["action"] == "HOLD":
            result = {"status": "hold", "message": "Model selected HOLD."}
            _finish_tick(store, tick_id, result)
            return result
        current_state, _ = store.read()
        if not current_state.get("armed") or current_state.get("emergency_stopped"):
            result = {"status": "stopped", "message": "Live automation was stopped before order submission."}
            _finish_tick(store, tick_id, result)
            return result
        if current_state.get("active_orders"):
            result = {"status": "skipped", "message": "An order is already being managed."}
            _finish_tick(store, tick_id, result)
            return result
        if context["open_stock_order_count"] or context["open_option_order_count"]:
            result = {"status": "skipped", "message": "Existing broker orders must be resolved first."}
            _finish_tick(store, tick_id, result)
            return result

        portfolio = _portfolio_snapshot(rh)
        current_state, _ = store.read()
        if not current_state.get("armed") or current_state.get("emergency_stopped"):
            result = {"status": "stopped", "message": "Live automation was stopped before order submission."}
            _finish_tick(store, tick_id, result)
            return result
        if portfolio_loss_exceeded(
            current_state["day_start_equity"], portfolio["equity"]
        ):
            def stop_before_order(state_value):
                state_value["armed"] = False
                state_value["emergency_stopped"] = True
                state_value["stop_reason"] = (
                    f"Daily loss limit reached ({MAX_DAILY_LOSS_USD:.0f} USD)."
                )
                return state_value

            update_state(store, stop_before_order)
            result = {"status": "halted", "message": "Daily loss limit reached before order submission."}
            _finish_tick(store, tick_id, result, failed=True)
            return result
        context["account_equity_usd"] = portfolio["equity"]
        context["cash_usd"] = portfolio["cash"]
        context["buying_power_usd"] = portfolio["buying_power"]
        context["current_stock_holdings"] = portfolio["holdings"]
        context["stock_exposure_usd"] = stock_exposure(portfolio["holdings"])[0]
        context["open_option_premium_usd"] = option_premium_from_positions(
            rh.options.get_open_option_positions()
        )
        if decision["action"] in {"BUY_STOCK", "SELL_STOCK"}:
            order_result = _stock_order(rh, decision, portfolio, submission_started)
        elif decision["action"] == "BUY_OPTION":
            order_result = _option_order(
                rh,
                decision,
                context,
                finite_number(
                    current_state.get("daily_option_spend_usd", 0),
                    "daily option spend",
                ),
                submission_started,
            )
        else:
            raise ValueError("Unsupported trade action.")

        order_id = order_result["id"]
        order_type = order_result["type"]

        def track(state_value):
            _track_order(state_value, order_id, order_type)
            if order_type == "option":
                state_value["daily_option_spend_usd"] = (
                    finite_number(
                        state_value.get("daily_option_spend_usd", 0),
                        "daily option spend",
                    )
                    + order_result["premium_usd"]
                )
            return state_value

        tracked = update_state(store, track)
        if not tracked.get("armed") or tracked.get("emergency_stopped"):
            final_state = _cancel_order_now(rh, order_id, order_type)
        else:
            final_state = _cancel_expired_order(rh, order_id, order_type)
        order_result["state"] = final_state

        def finish_order(state_value):
            if final_state in {
                "filled",
                "cancelled",
                "canceled",
                "rejected",
                "failed",
                "voided",
            }:
                state_value["active_orders"] = [
                    item
                    for item in state_value.get("active_orders", [])
                    if item.get("id") != order_id
                ]
            return state_value

        update_state(store, finish_order)
        result = {
            "status": "submitted",
            "message": "Limit order submitted and monitored for up to 60 seconds.",
            "order": order_result,
        }
        _finish_tick(store, tick_id, result)
        return result
    except Exception as error:
        logger.exception("Trade cycle stopped safely.")
        if submission_started[0]:
            try:
                def stop_ambiguous(state_value):
                    state_value["armed"] = False
                    state_value["emergency_stopped"] = True
                    state_value["stop_reason"] = (
                        "Order outcome may be ambiguous; reconcile in Robinhood before re-arming."
                    )
                    return state_value

                update_state(store, stop_ambiguous)
            except Exception:
                logger.exception("Could not persist the ambiguous-order stop.")
        result = {
            "status": "error",
            "message": str(error)[:240] or "Trade cycle stopped safely.",
        }
        try:
            _finish_tick(store, tick_id, result, failed=True)
        except Exception:
            logger.exception("Could not persist failed cycle state.")
        return result
