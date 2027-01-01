import unittest
import datetime as dt

from risk import (
    MAX_OPTIONS_PREMIUM_USD,
    option_contract_count,
    option_premium_from_positions,
    portfolio_limits,
    portfolio_loss_exceeded,
    short_exposure_allowed,
    stock_buy_budget,
    validate_decision,
    validate_option_quote,
)


class RiskGuardrailTests(unittest.TestCase):
    def test_decision_is_allowlisted_and_bounded(self):
        self.assertEqual(
            validate_decision(
                {
                    "action": "BUY_STOCK",
                    "symbol": "aapl",
                    "usd_amount": 50,
                    "rationale": "test",
                }
            )["symbol"],
            "AAPL",
        )
        with self.assertRaises(ValueError):
            validate_decision(
                {"action": "BUY_STOCK", "symbol": "NVDA", "usd_amount": 50.01}
            )
        self.assertEqual(
            validate_decision(
                {
                    "action": "BUY_OPTION",
                    "symbol": "SPY",
                    "usd_amount": 500,
                    "expiration_date": "2027-01-15",
                    "strike": 600,
                    "option_type": "call",
                }
            )["usd_amount"],
            500,
        )
        with self.assertRaises(ValueError):
            validate_decision(
                {"action": "BUY_STOCK", "symbol": "GME", "usd_amount": 10}
            )
        with self.assertRaises(ValueError):
            validate_decision(
                {"action": "SHORT_STOCK", "symbol": "SPY", "usd_amount": 10}
            )

    def test_options_require_liquid_quotes_and_respect_total_premium_cap(self):
        quote = validate_option_quote(
            {
                "bid_price": "1.00",
                "ask_price": "1.08",
                "mark_price": "1.04",
                "open_interest": "900",
                "volume": "200",
                "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            }
        )
        self.assertEqual(quote["limit_price"], 1.05)
        self.assertEqual(option_contract_count(50, 200, 1.05, 10_000, 1_000, 10_000, 10_000), 0)
        self.assertEqual(
            option_contract_count(
                500, 2_000, 0.4, 10_000, 5_000, 10_000, 10_000
            ),
            5,
        )
        self.assertEqual(
            option_contract_count(
                500, 2_500, 0.4, 10_000, 5_000, 10_000, 10_000
            ),
            0,
        )
        self.assertEqual(MAX_OPTIONS_PREMIUM_USD, 2_500)
        with self.assertRaises(ValueError):
            validate_option_quote(
                {
                    "bid_price": 1,
                    "ask_price": 1.4,
                    "mark_price": 1.2,
                    "open_interest": 700,
                    "volume": 150,
                    "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                }
            )
        with self.assertRaises(ValueError):
            validate_option_quote(
                {
                    "bid_price": 1,
                    "ask_price": 1.02,
                    "mark_price": 1.01,
                    "open_interest": 499,
                    "volume": 150,
                    "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                }
            )

    def test_missing_position_data_fails_closed(self):
        with self.assertRaises(ValueError):
            option_premium_from_positions([{"quantity": "1"}])
        self.assertFalse(short_exposure_allowed(0))

    def test_daily_loss_stop_uses_account_equity(self):
        self.assertTrue(portfolio_loss_exceeded(1000, 900))
        self.assertFalse(portfolio_loss_exceeded(1000, 900.01))

    def test_stock_budget_enforces_total_and_per_symbol_caps(self):
        self.assertEqual(
            stock_buy_budget(50, 10, 10_000, 10_000, 10_000, {}, "AAPL", 0),
            50,
        )
        self.assertEqual(
            stock_buy_budget(
                50,
                10,
                10_000,
                10_000,
                10_000,
                {"AAPL": {"equity": 1_500}},
                "AAPL",
                0,
            ),
            0,
        )
        self.assertEqual(
            stock_buy_budget(
                50,
                10,
                10_000,
                10_000,
                10_000,
                {"AAPL": {"equity": 5_000}},
                "MSFT",
                0,
            ),
            0,
        )
        self.assertEqual(
            stock_buy_budget(
                50,
                10,
                10_000,
                2_500,
                10_000,
                {},
                "AAPL",
                0,
            ),
            0,
        )

    def test_equity_percentages_reduce_caps_and_raise_cash_reserve(self):
        limits = portfolio_limits(4_000)
        self.assertEqual(limits["stock_total"], 2_000)
        self.assertEqual(limits["stock_per_symbol"], 600)
        self.assertEqual(limits["options_total"], 1_000)
        self.assertEqual(limits["combined_total"], 3_000)
        self.assertEqual(limits["cash_reserve"], 2_500)
        self.assertEqual(
            stock_buy_budget(
                50,
                10,
                4_000,
                2_700,
                10_000,
                {"AAPL": {"equity": 500}, "MSFT": {"equity": 1_475}},
                "AAPL",
                0,
            ),
            25,
        )
        self.assertEqual(
            stock_buy_budget(50, 10, 20_000, 5_040, 5_040, {}, "AAPL", 0),
            40,
        )


if __name__ == "__main__":
    unittest.main()
