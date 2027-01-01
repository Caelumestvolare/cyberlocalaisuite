import datetime as dt
import math
from datetime import timezone
from typing import Any


WATCHLIST = frozenset({"SPY", "QQQ", "NVDA", "AAPL", "TSLA"})
MAX_ORDER_USD = 50.0
MAX_OPTION_ORDER_USD = 500.0
MAX_DAILY_LOSS_USD = 100.0
MAX_SHORT_EXPOSURE_USD = 0.0
MAX_STOCK_EXPOSURE_USD = 5_000.0
MAX_STOCK_POSITION_USD = 1_500.0
MAX_OPTIONS_PREMIUM_USD = 2_500.0
MAX_COMBINED_EXPOSURE_USD = 7_500.0
MIN_CASH_RESERVE_USD = 2_500.0
MAX_OPTION_CONTRACTS_PER_ORDER = 5
STOCK_EXPOSURE_RATIO = 0.50
STOCK_POSITION_RATIO = 0.15
OPTIONS_EXPOSURE_RATIO = 0.25
COMBINED_EXPOSURE_RATIO = 0.75
CASH_RESERVE_RATIO = 0.25
MIN_OPTION_OPEN_INTEREST = 500
MIN_OPTION_VOLUME = 100
MAX_OPTION_SPREAD_RATIO = 0.10
OPTION_MULTIPLIER = 100


def finite_number(value: Any, label: str) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError) as error:
        raise ValueError(f"{label} must be a number.") from error
    if not math.isfinite(result):
        raise ValueError(f"{label} must be finite.")
    return result


def validate_decision(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict):
        raise ValueError("Model decision must be a JSON object.")

    action = data.get("action")
    symbol = str(data.get("symbol", "")).strip().upper()
    if action not in {"HOLD", "BUY_STOCK", "SELL_STOCK", "BUY_OPTION"}:
        raise ValueError("Unsupported action.")
    if action != "HOLD" and symbol not in WATCHLIST:
        raise ValueError("Symbol is not in the fixed trading allowlist.")

    amount = finite_number(data.get("usd_amount", 0), "usd_amount")
    max_amount = MAX_OPTION_ORDER_USD if action == "BUY_OPTION" else MAX_ORDER_USD
    if amount < 0 or amount > max_amount:
        raise ValueError(f"Order value exceeds the ${max_amount:.0f} hard limit.")

    decision = {
        "action": action,
        "symbol": symbol,
        "usd_amount": amount,
        "rationale": str(data.get("rationale", ""))[:500],
    }
    if action == "BUY_OPTION":
        expiration = str(data.get("expiration_date", ""))
        strike = finite_number(data.get("strike", 0), "strike")
        option_type = data.get("option_type")
        try:
            expiration_date = dt.date.fromisoformat(expiration)
        except ValueError as error:
            raise ValueError("Option expiration date is invalid.") from error
        if (
            expiration_date.isoformat() != expiration
            or option_type not in {"call", "put"}
            or strike <= 0
        ):
            raise ValueError("Option contract selection is incomplete or invalid.")
        decision.update(
            expiration_date=expiration,
            strike=strike,
            option_type=option_type,
        )
    return decision


def validate_option_quote(quote: Any) -> dict[str, float]:
    if not isinstance(quote, dict):
        raise ValueError("No option quote returned.")
    bid = finite_number(quote.get("bid_price"), "option bid")
    ask = finite_number(quote.get("ask_price"), "option ask")
    mark = finite_number(
        quote.get("mark_price", quote.get("adjusted_mark_price")),
        "option mark",
    )
    open_interest = finite_number(quote.get("open_interest"), "open interest")
    volume = finite_number(quote.get("volume"), "option volume")
    if bid <= 0 or ask < bid or mark <= 0:
        raise ValueError("Option quote is missing or crossed.")
    if open_interest < MIN_OPTION_OPEN_INTEREST:
        raise ValueError("Option rejected: open interest is below 500.")
    if volume < MIN_OPTION_VOLUME:
        raise ValueError("Option rejected: daily volume is below 100.")
    timestamp = quote.get("updated_at")
    if not isinstance(timestamp, str):
        raise ValueError("Option quote timestamp is missing.")
    try:
        updated = dt.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        if updated.tzinfo is None:
            updated = updated.replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise ValueError("Option quote timestamp is invalid.") from error
    if (dt.datetime.now(timezone.utc) - updated.astimezone(timezone.utc)).total_seconds() > 900:
        raise ValueError("Option quote is stale.")
    if (ask - bid) / mark > MAX_OPTION_SPREAD_RATIO:
        raise ValueError("Option rejected: bid-ask spread exceeds 10% of mark.")
    midpoint = (bid + ask) / 2
    limit_price = min(ask, midpoint + 0.01)
    return {
        "bid": bid,
        "ask": ask,
        "mark": mark,
        "midpoint": midpoint,
        "limit_price": round(limit_price, 2),
    }


def portfolio_limits(equity: float) -> dict[str, float]:
    account_equity = finite_number(equity, "account equity")
    if account_equity <= 0:
        raise ValueError("Account equity must be positive.")
    return {
        "stock_total": min(MAX_STOCK_EXPOSURE_USD, account_equity * STOCK_EXPOSURE_RATIO),
        "stock_per_symbol": min(MAX_STOCK_POSITION_USD, account_equity * STOCK_POSITION_RATIO),
        "options_total": min(MAX_OPTIONS_PREMIUM_USD, account_equity * OPTIONS_EXPOSURE_RATIO),
        "combined_total": min(
            MAX_COMBINED_EXPOSURE_USD, account_equity * COMBINED_EXPOSURE_RATIO
        ),
        "cash_reserve": max(MIN_CASH_RESERVE_USD, account_equity * CASH_RESERVE_RATIO),
    }


def stock_exposure(holdings: Any) -> tuple[float, dict[str, float]]:
    if not isinstance(holdings, dict):
        raise ValueError("Could not verify stock exposure.")
    by_symbol: dict[str, float] = {}
    for symbol, position in holdings.items():
        if not isinstance(position, dict):
            raise ValueError("Could not verify stock exposure.")
        equity = finite_number(position.get("equity"), "stock position value")
        if equity < 0:
            raise ValueError("Short stock positions are unsupported.")
        by_symbol[str(symbol).upper()] = equity
    return sum(by_symbol.values()), by_symbol


def stock_buy_budget(
    requested_usd: float,
    price: float,
    equity: float,
    cash: float,
    buying_power: float,
    holdings: Any,
    symbol: str,
    option_premium_usd: float,
) -> float:
    requested = finite_number(requested_usd, "requested stock value")
    stock_price = finite_number(price, "stock limit price")
    account_cash = finite_number(cash, "cash balance")
    buying_power_amount = finite_number(buying_power, "buying power")
    option_premium = finite_number(option_premium_usd, "option exposure")
    if requested <= 0 or stock_price <= 0 or account_cash < 0 or buying_power_amount < 0:
        return 0.0
    limits = portfolio_limits(equity)
    stock_total, positions = stock_exposure(holdings)
    symbol_value = positions.get(symbol.upper(), 0.0)
    return max(
        0.0,
        min(
            requested,
            MAX_ORDER_USD,
            limits["stock_total"] - stock_total,
            limits["stock_per_symbol"] - symbol_value,
            limits["combined_total"] - stock_total - option_premium,
            account_cash - limits["cash_reserve"],
            buying_power_amount,
        ),
    )


def option_contract_count(
    requested_usd: float,
    open_premium_usd: float,
    limit_price: float,
    equity: float,
    stock_value_usd: float,
    cash: float,
    buying_power: float,
    committed_premium_usd: float = 0.0,
) -> int:
    requested = finite_number(requested_usd, "requested option value")
    open_premium = finite_number(open_premium_usd, "open option premium")
    limit = finite_number(limit_price, "option limit price")
    stock_value = finite_number(stock_value_usd, "stock exposure")
    account_cash = finite_number(cash, "cash balance")
    buying_power_amount = finite_number(buying_power, "buying power")
    committed = finite_number(committed_premium_usd, "committed option premium")
    if (
        requested <= 0
        or open_premium < 0
        or committed < 0
        or limit <= 0
        or account_cash < 0
        or buying_power_amount < 0
    ):
        return 0
    limits = portfolio_limits(equity)
    current_options = max(open_premium, committed)
    remaining = min(
        limits["options_total"] - current_options,
        limits["combined_total"] - stock_value - current_options,
        account_cash - limits["cash_reserve"],
        buying_power_amount,
    )
    budget = min(requested, MAX_OPTION_ORDER_USD, remaining)
    if budget <= 0:
        return 0
    return max(
        0,
        min(
            MAX_OPTION_CONTRACTS_PER_ORDER,
            math.floor(budget / (limit * OPTION_MULTIPLIER)),
        ),
    )


def option_premium_from_positions(positions: Any) -> float:
    if not isinstance(positions, list):
        raise ValueError("Could not verify existing option exposure.")
    total = 0.0
    for position in positions:
        if not isinstance(position, dict):
            raise ValueError("Could not verify existing option exposure.")
        quantity = finite_number(position.get("quantity"), "option quantity")
        average_price = finite_number(
            position.get("average_price"), "option average price"
        )
        if quantity < 0:
            raise ValueError("Short option positions are unsupported.")
        total += quantity * average_price * OPTION_MULTIPLIER
    return total


def portfolio_loss_exceeded(start_equity: float, current_equity: float) -> bool:
    start = finite_number(start_equity, "daily starting equity")
    current = finite_number(current_equity, "current equity")
    return start - current >= MAX_DAILY_LOSS_USD


def short_exposure_allowed(_: float) -> bool:
    return False
