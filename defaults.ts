import type {
  ConnectorConfig,
  PaperPortfolio,
  PluginDefinition,
  SuiteData,
  SystemPromptPreset,
  WorkspaceFile,
} from "../types/suite";

const NOW = () => new Date().toISOString();

export const DEFAULT_PROMPTS: SystemPromptPreset[] = [
  {
    id: "prompt-default",
    name: "Principal Research Engineer",
    category: "General",
    content:
      "You are a concise, technically rigorous local AI workbench assistant. Format responses cleanly with Markdown headings, tables, and runnable Python code blocks when helpful. Never fabricate live market quotes—reference the workspace files, live market connectors, or Python scripts the user attaches.",
    thinkingLevel: "medium",
    updatedAt: NOW(),
  },
  {
    id: "prompt-quant",
    name: "Quant & Robinhood Strategy Analyst",
    category: "Quant",
    content:
      "You are an institutional-grade quantitative trading analyst. Focus on risk-adjusted returns, drawdown control, position sizing (Kelly fraction / volatility targeting), options Greeks, and backtestable Python logic compatible with the local Robinhood paper sandbox and live Yahoo Finance feed.",
    thinkingLevel: "high",
    updatedAt: NOW(),
  },
  {
    id: "prompt-python",
    name: "Python & Data Pipeline Architect",
    category: "Coding",
    content:
      "You write clean, dependency-light Python 3 scripts optimized for in-browser execution (Pyodide) as well as local workstations. Prefer standard library modules (math, statistics, json, csv, datetime) and clean modular functions. Output runnable code inside ```python blocks so the user can execute them directly.",
    thinkingLevel: "medium",
    updatedAt: NOW(),
  },
  {
    id: "prompt-unfiltered",
    name: "Direct Unfiltered Research (Abliterated)",
    category: "Research",
    content:
      "Respond directly, neutrally, and analytically without unnecessary disclaimers or preamble. Prioritize factual precision, clear trade-offs, and actionable steps. Designed for pairing with local abliterated Qwen and Llama checkpoints.",
    thinkingLevel: "low",
    updatedAt: NOW(),
  },
];

export const DEFAULT_FILES: WorkspaceFile[] = [
  {
    id: "file-strategy-py",
    name: "strategy_momentum.py",
    path: "/workspace/strategy_momentum.py",
    language: "python",
    content: `"""
Simple Momentum & RSI Scanner
Runs directly in-browser via Pyodide with live workspace quote data.
"""
import statistics

# Pull injected quotes from the CipherLocal market connector bridge
def sma(values, period):
    if len(values) < period:
        return None
    return sum(values[-period:]) / period

def rsi(values, period=14):
    if len(values) <= period:
        return 50.0
    gains, losses = [], []
    for i in range(-period, 0):
        delta = values[i] - values[i - 1]
        if delta >= 0:
            gains.append(delta)
            losses.append(0.0)
        else:
            gains.append(0.0)
            losses.append(abs(delta))
    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period
    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return 100.0 - (100.0 / (1.0 + rs))

quotes = CIPHER_CONTEXT.get("quotes", {})
if not quotes:
    print("No live quotes cached yet. Open Market Feeds and refresh, or analyze sample prices:")
    sample = [132.4, 133.1, 132.8, 134.5, 135.2, 134.9, 136.4, 137.1, 136.8, 138.2, 139.0, 138.5, 139.7, 140.4, 141.1]
    print(f"Sample SMA(5): {sma(sample, 5):.2f} | RSI(14): {rsi(sample, 14):.1f}")
else:
    print(f"{'SYMBOL':<10} {'PRICE':>10} {'DAY %':>9} {'SMA(5)':>10} {'RSI':>8}")
    print("-" * 52)
    for sym, q in quotes.items():
        series = [pt["price"] for pt in q.get("series", [])]
        s5 = sma(series, 5)
        r14 = rsi(series, 14)
        s5_str = f"{s5:.2f}" if s5 is not None else "n/a"
        print(f"{sym:<10} {q['price']:>10.2f} {q['changePercent']:>+8.2f}% {s5_str:>10} {r14:>8.1f}")
`,
    sizeBytes: 1580,
    updatedAt: NOW(),
  },
  {
    id: "file-notes-md",
    name: "robinhood_bridge_guide.md",
    path: "/workspace/robinhood_bridge_guide.md",
    language: "markdown",
    content: `# Local Robinhood Trading Bridge

CipherLocal includes a built-in **Paper Trading Ledger** encrypted inside your browser vault so you can test orders against live quotes immediately.

## Connecting Your Own Local Robinhood Relay

Because browsers cannot bypass CORS or hold brokerage session cookies safely against third-party origins, run a tiny local bridge on your machine when trading live with \`robin_stocks\`:

\`\`\`python
# Local bridge example (run on your own workstation, never expose publicly)
# pip install flask flask-cors robin_stocks
from flask import Flask, jsonify
import robin_stocks.robinhood as r

app = Flask(__name__)

@app.get("/positions")
def positions():
    return jsonify(r.build_holdings())
\`\`\`

Point the **Robinhood Local Relay** connector in the **Market Feeds** tab to \`http://127.0.0.1:8787\`. All configuration notes remain stored exclusively in your local AES-256-GCM vault.
`,
    sizeBytes: 860,
    updatedAt: NOW(),
  },
  {
    id: "file-watchlist-json",
    name: "watchlist_config.json",
    path: "/workspace/watchlist_config.json",
    language: "json",
    content: JSON.stringify(
      {
        desk: "Personal Multi-Asset",
        riskPerTradePct: 1.5,
        maxPositionPct: 20,
        tickers: ["NVDA", "AAPL", "TSLA", "SPY", "MSFT", "BTC-USD", "ETH-USD"],
      },
      null,
      2
    ),
    sizeBytes: 195,
    updatedAt: NOW(),
  },
];

export const DEFAULT_CONNECTORS: ConnectorConfig[] = [
  {
    id: "conn-yahoo",
    name: "Yahoo Finance Live Feed",
    provider: "yahoo_finance",
    enabled: true,
    endpointUrl: "/api/market/quotes",
    accountLabel: "Public market feed (no key required)",
    notes: "Intraday equity, ETF, index, and crypto quotes routed via the local server proxy.",
  },
  {
    id: "conn-rh-paper",
    name: "Robinhood Paper Ledger",
    provider: "robinhood_paper",
    enabled: true,
    endpointUrl: "indexeddb://local-vault/portfolio",
    accountLabel: "Encrypted local sandbox ($100,000 start)",
    notes: "Execute simulated market and limit orders against live feed prices with local PnL tracking.",
  },
  {
    id: "conn-rh-bridge",
    name: "Robinhood Local Relay",
    provider: "robinhood_bridge",
    enabled: false,
    endpointUrl: "http://127.0.0.1:8787",
    accountLabel: "Optional local robin_stocks bridge",
    notes: "Connects directly to your self-hosted local Python bridge for read/trade execution.",
  },
  {
    id: "conn-coingecko",
    name: "CoinGecko Spot Crypto",
    provider: "coingecko",
    enabled: true,
    endpointUrl: "https://api.coingecko.com/api/v3",
    accountLabel: "Public REST spot feed",
    notes: "Direct crypto ticker spot pricing used by Python scripts and custom plugins.",
  },
  {
    id: "conn-alpaca",
    name: "Alpaca Markets API",
    provider: "alpaca",
    enabled: false,
    endpointUrl: "https://paper-api.alpaca.markets",
    accountLabel: "Optional external brokerage REST",
    notes: "Configure custom paper/live brokerage endpoint inside your encrypted local vault.",
  },
];

export const DEFAULT_PORTFOLIO: PaperPortfolio = {
  cash: 64250,
  startingCash: 100000,
  positions: [
    { symbol: "NVDA", shares: 120, avgCost: 128.5 },
    { symbol: "AAPL", shares: 45, avgCost: 224.0 },
    { symbol: "SPY", shares: 18, avgCost: 565.0 },
  ],
  orders: [
    {
      id: "ord-seed-1",
      symbol: "NVDA",
      side: "buy",
      orderType: "market",
      qty: 120,
      price: 128.5,
      total: 15420,
      status: "filled",
      createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
    },
    {
      id: "ord-seed-2",
      symbol: "AAPL",
      side: "buy",
      orderType: "limit",
      qty: 45,
      price: 224.0,
      total: 10080,
      status: "filled",
      createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    },
    {
      id: "ord-seed-3",
      symbol: "SPY",
      side: "buy",
      orderType: "market",
      qty: 18,
      price: 565.0,
      total: 10170,
      status: "filled",
      createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    },
  ],
};

export const DEFAULT_PLUGINS: PluginDefinition[] = [
  {
    id: "plugin-market-quote",
    name: "live_market_quote",
    version: "1.0.0",
    category: "Data",
    description: "Fetches a live quote and intraday change summary for any stock, ETF, or crypto ticker.",
    enabled: true,
    builtIn: true,
    parametersSchema: {
      symbol: { type: "string", description: "Ticker symbol (e.g. NVDA, AAPL, BTC-USD)", default: "NVDA" },
    },
    handlerCode: `const symbol = String(params.symbol || "NVDA").toUpperCase();
const quote = await ctx.fetchQuote(symbol);
return {
  symbol: quote.symbol,
  name: quote.shortName,
  price: quote.price,
  change: Number(quote.change.toFixed(2)),
  changePercent: Number(quote.changePercent.toFixed(2)),
  dayHigh: quote.dayHigh,
  dayLow: quote.dayLow,
  volume: quote.volume,
  source: quote.source
};`,
  },
  {
    id: "plugin-portfolio-snapshot",
    name: "robinhood_portfolio_snapshot",
    version: "1.0.0",
    category: "Trading",
    description: "Returns cash balance, open positions, and recent order count from the encrypted local paper ledger.",
    enabled: true,
    builtIn: true,
    parametersSchema: {},
    handlerCode: `const portfolio = ctx.getPortfolio();
return {
  cash: portfolio.cash,
  startingCash: portfolio.startingCash,
  positionCount: portfolio.positions.length,
  positions: portfolio.positions,
  totalOrders: portfolio.orders.length,
  latestOrders: portfolio.orders.slice(0, 5)
};`,
  },
  {
    id: "plugin-technicals",
    name: "technical_indicators",
    version: "1.0.0",
    category: "Trading",
    description: "Computes SMA(5), SMA(10), RSI(14), and intraday volatility for a ticker from live series data.",
    enabled: true,
    builtIn: true,
    parametersSchema: {
      symbol: { type: "string", description: "Ticker symbol", default: "SPY" },
    },
    handlerCode: `const symbol = String(params.symbol || "SPY").toUpperCase();
const quote = await ctx.fetchQuote(symbol);
const prices = (quote.series || []).map(p => p.price);
const avg = arr => arr.reduce((a, b) => a + b, 0) / Math.max(arr.length, 1);
const sma5 = prices.length >= 5 ? avg(prices.slice(-5)) : null;
const sma10 = prices.length >= 10 ? avg(prices.slice(-10)) : null;
let gains = 0, losses = 0;
const n = Math.min(14, Math.max(prices.length - 1, 1));
for (let i = prices.length - n; i < prices.length; i++) {
  const d = prices[i] - prices[i - 1];
  if (d >= 0) gains += d; else losses += Math.abs(d);
}
const rsi = losses === 0 ? 100 : 100 - 100 / (1 + (gains / n) / (losses / n));
return {
  symbol: quote.symbol,
  samples: prices.length,
  lastPrice: Number(quote.price.toFixed(2)),
  sma5: sma5 ? Number(sma5.toFixed(2)) : null,
  sma10: sma10 ? Number(sma10.toFixed(2)) : null,
  rsi14: Number(rsi.toFixed(1)),
  signal: rsi < 30 ? "oversold" : rsi > 70 ? "overbought" : "neutral"
};`,
  },
  {
    id: "plugin-file-search",
    name: "workspace_file_search",
    version: "1.0.0",
    category: "Files",
    description: "Searches all local workspace files for a keyword or snippet and returns matching file names and lines.",
    enabled: true,
    builtIn: true,
    parametersSchema: {
      query: { type: "string", description: "Case-insensitive search term", default: "rsi" },
    },
    handlerCode: `const q = String(params.query || "").toLowerCase();
const files = ctx.listFiles();
const matches = [];
for (const file of files) {
  if (!q) {
    matches.push({ name: file.name, language: file.language, sizeBytes: file.sizeBytes });
    continue;
  }
  const lines = file.content.split("\\n");
  const hits = lines
    .map((line, i) => ({ line: i + 1, text: line.trim() }))
    .filter(item => item.text.toLowerCase().includes(q))
    .slice(0, 5);
  if (hits.length > 0 || file.name.toLowerCase().includes(q)) {
    matches.push({ name: file.name, hits });
  }
}
return { query: q, matchedFiles: matches.length, results: matches };`,
  },
  {
    id: "plugin-crypto-hash",
    name: "sha256_digest",
    version: "1.0.0",
    category: "Crypto",
    description: "Computes a Web Crypto SHA-256 hash of any text string for verifying payloads or plugin signatures.",
    enabled: false,
    builtIn: true,
    parametersSchema: {
      text: { type: "string", description: "Text to hash", default: "cipherlocal" },
    },
    handlerCode: `const input = String(params.text || "");
const digest = await ctx.sha256(input);
return { algorithm: "SHA-256", inputLength: input.length, hex: digest };`,
  },
];

export function createInitialSuiteData(): SuiteData {
  const createdAt = NOW();
  const initialConversationId = "conv-welcome";
  return {
    conversations: [
      {
        id: initialConversationId,
        title: "Welcome & Local Suite Setup",
        modelId: "cloud:gemini-helium",
        systemPromptId: "prompt-default",
        messages: [
          {
            id: "msg-welcome-1",
            role: "assistant",
            content: `Welcome to **CipherLocal AI Suite** — your dark-mode workbench for local and cloud AI inference, encrypted workspace files, in-browser Python execution, live market feeds, and custom plugins.

### What you can run right now
- **Chat with Cloud, WebGPU, or Ollama**: Switch seamlessly between cloud streaming, browser-native WebGPU models (\`Llama 3.2\`, \`Qwen2.5\`), or your local Ollama/llama.cpp server hosting HuggingFace **abliterated Qwen & Llama** checkpoints.
- **Run Python directly in chat**: Click **Run in Python** on any Python code block below to execute it in-browser via Pyodide with live market quote access.
- **Encrypt everything locally**: Open **Vault** to enable **AES-256-GCM** end-to-end encryption (PBKDF2 250k rounds) over all chats, files, prompts, and Robinhood paper positions.

\`\`\`python
import math
tickers = ["NVDA", "AAPL", "SPY"]
print("CipherLocal Python runtime check:", ", ".join(tickers))
print("Annualized volatility example (daily 1.8%):", round(0.018 * math.sqrt(252) * 100, 2), "%")
\`\`\``,
            timestamp: createdAt,
            modelName: "Gemini Helium (Cloud)",
            backend: "cloud",
          },
        ],
        attachedFileIds: [],
        createdAt,
        updatedAt: createdAt,
      },
    ],
    activeConversationId: initialConversationId,
    files: DEFAULT_FILES,
    prompts: DEFAULT_PROMPTS,
    customModels: [],
    connectors: DEFAULT_CONNECTORS,
    portfolio: DEFAULT_PORTFOLIO,
    plugins: DEFAULT_PLUGINS,
    settings: {
      activeModelId: "cloud:gemini-helium",
      ollamaEndpoint: "http://127.0.0.1:11434",
      ollamaModelName: "hf.co/mlabonne/Qwen2.5-7B-Instruct-abliterated",
      thinkingLevel: "medium",
      autoRefreshMarkets: false,
      watchlist: ["NVDA", "AAPL", "TSLA", "SPY", "MSFT", "BTC-USD", "ETH-USD"],
      selectedSymbol: "NVDA",
    },
    schemaVersion: 1,
  };
}
