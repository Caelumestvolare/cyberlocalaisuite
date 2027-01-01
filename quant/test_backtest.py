import json
import subprocess
import sys
import unittest
from datetime import date, timedelta
from pathlib import Path


BACKTEST_SCRIPT = Path(__file__).with_name("backtest.py")


class BacktestProcessTests(unittest.TestCase):
    def test_sma_backtest_returns_metrics_and_trade_fills(self):
        closes = [10, 9, 8, 7, 8, 9, 10, 11, 12, 11, 10, 9, 8, 7]
        first_date = date(2023, 1, 2)
        bars = [
            {
                "date": (first_date + timedelta(days=index)).isoformat(),
                "open": close,
                "high": close + 0.25,
                "low": close - 0.25,
                "close": close,
                "volume": 1000,
            }
            for index, close in enumerate(closes)
        ]
        payload = {
            "symbol": "TEST",
            "startDate": bars[0]["date"],
            "endDate": bars[-1]["date"],
            "startingCash": 10000,
            "strategy": {"fastPeriod": 2, "slowPeriod": 3, "stake": 5},
            "bars": bars,
        }
        process = subprocess.run(
            [sys.executable, str(BACKTEST_SCRIPT)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertEqual(process.returncode, 0, process.stderr)
        result = json.loads(process.stdout)
        self.assertEqual(result["symbol"], "TEST")
        self.assertGreater(result["endingValue"], 0)
        self.assertAlmostEqual(
            result["returnPct"],
            (result["endingValue"] - result["startingCash"])
            / result["startingCash"]
            * 100,
        )
        self.assertGreaterEqual(result["maxDrawdownPct"], 0)
        self.assertTrue(result["trades"])
        self.assertEqual(
            {trade["side"] for trade in result["trades"]}, {"buy", "sell"}
        )

    def test_rejects_non_stock_crypto_pairs(self):
        payload = {
            "symbol": "BTC-USD",
            "startDate": "2023-01-01",
            "endDate": "2023-02-01",
            "startingCash": 1000,
            "strategy": {"fastPeriod": 2, "slowPeriod": 3, "stake": 1},
            "bars": [],
        }
        process = subprocess.run(
            [sys.executable, str(BACKTEST_SCRIPT)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            check=False,
        )

        self.assertNotEqual(process.returncode, 0)
        self.assertIn("Invalid stock symbol", process.stderr)


if __name__ == "__main__":
    unittest.main()
