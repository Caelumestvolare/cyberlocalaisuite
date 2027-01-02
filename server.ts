import "dotenv/config";
import express, { type Request, type Response } from "express";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import { isStockSymbol } from "./lib/marketSymbols";
import type { BacktestResult } from "./types/suite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";
const isProd = process.env.NODE_ENV === "production";

const REPO_ID_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const VALID_RANGES = new Set(["1d", "5d", "1mo", "3mo", "6mo", "1y"]);
const VALID_INTERVALS = new Set(["1m", "5m", "15m", "30m", "1h", "1d", "1wk"]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function mapCloudModel(requested?: string): string {
  const allowed = new Set(["gemini-helium", "gemini-3.5-flash-lite"]);
  if (requested && allowed.has(requested)) {
    return requested;
  }
  return "gemini-helium";
}

interface IncomingMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

interface IncomingFileContext {
  name: string;
  content: string;
}

interface IncomingPluginMeta {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

interface YahooQuoteResult {
  symbol: string;
  shortName: string;
  currency: string;
  exchange: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  marketState: string;
  updatedAt: string;
  series: Array<{ time: number; price: number }>;
  source: "yahoo_finance";
}

interface HistoricalBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface BacktestInput {
  symbol: string;
  startDate: string;
  endDate: string;
  startingCash: number;
  strategy: {
    fastPeriod: number;
    slowPeriod: number;
    stake: number;
  };
}

function parseBacktestInput(body: unknown): BacktestInput | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  const strategy =
    value.strategy && typeof value.strategy === "object"
      ? (value.strategy as Record<string, unknown>)
      : {};
  const symbol =
    typeof value.symbol === "string" ? value.symbol.trim().toUpperCase() : "";
  const startDate = typeof value.startDate === "string" ? value.startDate : "";
  const endDate = typeof value.endDate === "string" ? value.endDate : "";
  const startingCash = Number(value.startingCash);
  const fastPeriod = Number(strategy.fastPeriod);
  const slowPeriod = Number(strategy.slowPeriod);
  const stake = Number(strategy.stake);
  const dateIsValid = (date: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)) &&
    new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) === date;

  if (
    !isStockSymbol(symbol) ||
    !dateIsValid(startDate) ||
    !dateIsValid(endDate) ||
    startDate >= endDate ||
    Date.parse(`${endDate}T00:00:00.000Z`) > Date.now() ||
    Date.parse(`${endDate}T00:00:00.000Z`) -
      Date.parse(`${startDate}T00:00:00.000Z`) >
      10 * 366 * 24 * 60 * 60 * 1000 ||
    !Number.isFinite(startingCash) ||
    startingCash <= 0 ||
    startingCash > 1_000_000_000 ||
    !Number.isInteger(fastPeriod) ||
    fastPeriod < 2 ||
    fastPeriod > 200 ||
    !Number.isInteger(slowPeriod) ||
    slowPeriod <= fastPeriod ||
    slowPeriod > 500 ||
    !Number.isFinite(stake) ||
    stake <= 0 ||
    stake > 1_000_000
  ) {
    return null;
  }

  return {
    symbol,
    startDate,
    endDate,
    startingCash,
    strategy: { fastPeriod, slowPeriod, stake },
  };
}

async function fetchYahooHistory(
  symbol: string,
  startDate: string,
  endDate: string
): Promise<HistoricalBar[]> {
  const period1 = Math.floor(Date.parse(`${startDate}T00:00:00.000Z`) / 1000);
  const endExclusive = new Date(`${endDate}T00:00:00.000Z`);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
  const period2 = Math.floor(endExclusive.getTime() / 1000);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d&includePrePost=false`;
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    throw new Error(`Yahoo Finance returned HTTP ${response.status} for ${symbol}.`);
  }

  const payload = (await response.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
      error?: { description?: string } | null;
    };
  };
  const result = payload.chart?.result?.[0];
  if (!result) {
    throw new Error(
      payload.chart?.error?.description || `No historical data found for ${symbol}.`
    );
  }
  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0];
  if (!quote) throw new Error(`Yahoo Finance returned no price history for ${symbol}.`);

  return timestamps.flatMap((timestamp, index) => {
    const open = quote.open?.[index];
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    const volume = quote.volume?.[index];
    if (
      typeof open !== "number" ||
      typeof high !== "number" ||
      typeof low !== "number" ||
      typeof close !== "number" ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      return [];
    }
    return [
      {
        date: new Date(timestamp * 1000).toISOString().slice(0, 10),
        open,
        high,
        low,
        close,
        volume: typeof volume === "number" && Number.isFinite(volume) ? volume : 0,
      },
    ];
  });
}

function runLocalBacktest(
  input: BacktestInput,
  bars: HistoricalBar[]
): Promise<BacktestResult> {
  return new Promise((resolve, reject) => {
    const executable = process.env.PYTHON || "python3";
    const script = path.join(__dirname, "quant", "backtest.py");
    const child = spawn(executable, [script], { cwd: __dirname });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (error?: Error, result?: BacktestResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else if (result) resolve(result);
      else reject(new Error("Backtest process returned no result."));
    };
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("Local Backtrader process timed out."));
    }, 30_000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > 2_000_000) {
        child.kill("SIGKILL");
        finish(new Error("Backtest result exceeded the output limit."));
      }
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      finish(new Error(`Unable to start Python (${executable}): ${error.message}`));
    });
    child.on("close", (code) => {
      if (settled) return;
      if (code !== 0) {
        finish(new Error(stderr.trim() || `Backtrader exited with status ${code}.`));
        return;
      }
      try {
        finish(undefined, JSON.parse(stdout) as BacktestResult);
      } catch {
        finish(new Error("Backtrader returned invalid JSON."));
      }
    });
    child.stdin.on("error", (error) => {
      finish(new Error(`Could not send market history to Backtrader: ${error.message}`));
    });
    child.stdin.end(JSON.stringify({ ...input, bars }));
  });
}

async function proxyBrokerControl(
  req: Request,
  res: Response,
  endpoint: "status" | "account" | "arm" | "stop"
): Promise<void> {
  const normalizeIapEmail = (value: string): string =>
    value.replace(/^accounts\.google\.com:/i, "").trim().toLowerCase();
  const expectedEmail = process.env.BROKER_OPERATOR_EMAIL
    ? normalizeIapEmail(process.env.BROKER_OPERATOR_EMAIL)
    : "";
  const executorUrl = process.env.BROKER_EXECUTOR_URL?.trim().replace(/\/+$/, "");
  if (!expectedEmail || !executorUrl) {
    res.status(503).json({ error: "Broker executor is not configured on this app." });
    return;
  }

  const authenticatedHeader = req.get("x-goog-authenticated-user-email")?.trim() ?? "";
  if (!authenticatedHeader) {
    res.status(403).json({
      error: "No IAP-authenticated email reached the app. Check that this request passes through IAP.",
    });
    return;
  }
  if (normalizeIapEmail(authenticatedHeader) !== expectedEmail) {
    res.status(403).json({
      error: "The IAP-authenticated account does not match BROKER_OPERATOR_EMAIL on the app service.",
    });
    return;
  }
  if (endpoint === "arm" && req.body?.reconciled !== true) {
    res.status(400).json({ error: "Explicit broker reconciliation confirmation is required." });
    return;
  }

  try {
    const tokenUrl = new URL(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity"
    );
    tokenUrl.searchParams.set("audience", executorUrl);
    tokenUrl.searchParams.set("format", "full");
    const tokenResponse = await fetch(tokenUrl, {
      headers: { "Metadata-Flavor": "Google" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!tokenResponse.ok) {
      throw new Error(`Metadata server returned HTTP ${tokenResponse.status}.`);
    }
    const token = await tokenResponse.text();
    const executorPath =
      endpoint === "status" || endpoint === "account"
        ? endpoint
        : `control/${endpoint}`;
    const requestHeaders: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    const requestBody =
      endpoint === "arm" ? JSON.stringify({ reconciled: true }) : undefined;
    if (requestBody) requestHeaders["Content-Type"] = "application/json";
    const response = await fetch(`${executorUrl}/${executorPath}`, {
      method: endpoint === "status" || endpoint === "account" ? "GET" : "POST",
      headers: requestHeaders,
      body: requestBody,
      signal: AbortSignal.timeout(12_000),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      detail?: string;
      error?: string;
    };
    if (!response.ok) {
      res.status(response.status).json({
        error: payload.detail || payload.error || "Broker executor request failed.",
      });
      return;
    }
    res.json(payload);
  } catch (error) {
    console.error("Broker executor proxy failed:", error);
    res.status(502).json({ error: "Broker executor could not be reached." });
  }
}

async function fetchYahooQuote(
  rawSymbol: string,
  range = "1d",
  interval = "5m"
): Promise<YahooQuoteResult> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!isStockSymbol(symbol)) {
    throw new Error(`Invalid ticker symbol: ${rawSymbol}`);
  }
  const safeRange = VALID_RANGES.has(range) ? range : "1d";
  const safeInterval = VALID_INTERVALS.has(interval) ? interval : "5m";

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(safeRange)}&interval=${encodeURIComponent(safeInterval)}&includePrePost=false`;
  const resp = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) {
    throw new Error(`Market feed returned HTTP ${resp.status} for ${symbol}`);
  }

  const data = (await resp.json()) as {
    chart?: {
      result?: Array<{
        meta?: Record<string, unknown>;
        timestamp?: number[];
        indicators?: {
          quote?: Array<{ close?: Array<number | null>; volume?: Array<number | null> }>;
        };
      }>;
      error?: { description?: string } | null;
    };
  };

  const result = data.chart?.result?.[0];
  if (!result || !result.meta) {
    const desc = data.chart?.error?.description || `No data found for ${symbol}`;
    throw new Error(desc);
  }

  const meta = result.meta;
  const price = Number(meta.regularMarketPrice ?? 0);
  const previousClose = Number(
    meta.chartPreviousClose ?? meta.previousClose ?? price
  );
  const change = price - previousClose;
  const changePercent = previousClose ? (change / previousClose) * 100 : 0;

  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  const series: Array<{ time: number; price: number }> = [];

  for (let i = 0; i < timestamps.length; i += 1) {
    const c = closes[i];
    if (typeof c === "number" && Number.isFinite(c)) {
      series.push({ time: timestamps[i] * 1000, price: c });
    }
  }

  return {
    symbol: String(meta.symbol || symbol),
    shortName: String(meta.shortName || meta.longName || symbol),
    currency: String(meta.currency || "USD"),
    exchange: String(meta.exchangeName || "MARKET"),
    price,
    previousClose,
    change,
    changePercent,
    dayHigh: Number(meta.regularMarketDayHigh ?? price),
    dayLow: Number(meta.regularMarketDayLow ?? price),
    volume: Number(meta.regularMarketVolume ?? 0),
    marketState: String(meta.marketState || "LIVE"),
    updatedAt: new Date().toISOString(),
    series: series.slice(-90),
    source: "yahoo_finance",
  };
}

function createApp() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      cloudAvailable: Boolean(process.env.GEMINI_API_KEY),
      serverTime: new Date().toISOString(),
    });
  });

  app.get("/api/broker/status", (req: Request, res: Response) => {
    void proxyBrokerControl(req, res, "status");
  });
  app.get("/api/broker/account", (req: Request, res: Response) => {
    void proxyBrokerControl(req, res, "account");
  });
  app.post("/api/broker/arm", (req: Request, res: Response) => {
    void proxyBrokerControl(req, res, "arm");
  });
  app.post("/api/broker/stop", (req: Request, res: Response) => {
    void proxyBrokerControl(req, res, "stop");
  });

  app.post("/api/chat", async (req: Request, res: Response) => {
    const body = req.body as {
      model?: string;
      systemPrompt?: string;
      messages?: IncomingMessage[];
      attachedFiles?: IncomingFileContext[];
      enabledPlugins?: IncomingPluginMeta[];
      thinkingLevel?: "minimal" | "low" | "medium" | "high";
    };

    const messages = Array.isArray(body?.messages) ? body.messages : [];
    if (messages.length === 0) {
      res.status(400).json({ error: "At least one message is required." });
      return;
    }

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Cloud engine unavailable.",
      });
      return;
    }

    const systemParts: string[] = [];
    if (typeof body.systemPrompt === "string" && body.systemPrompt.trim()) {
      systemParts.push(body.systemPrompt.trim());
    }

    if (Array.isArray(body.attachedFiles) && body.attachedFiles.length > 0) {
      const filesBlock = body.attachedFiles
        .slice(0, 8)
        .map(
          (f) =>
            `--- Attached File: ${String(f.name).slice(0, 120)} ---\n${String(f.content).slice(0, 24000)}`
        )
        .join("\n\n");
      systemParts.push(`Workspace Context Files:\n${filesBlock}`);
    }

    if (Array.isArray(body.enabledPlugins) && body.enabledPlugins.length > 0) {
      const toolSummary = body.enabledPlugins
        .slice(0, 12)
        .map(
          (p) =>
            `- ${String(p.name)}: ${String(p.description)} (params: ${JSON.stringify(p.parameters ?? {})})`
        )
        .join("\n");
      systemParts.push(
        `The user has the following modular client-side tool plugins enabled in their suite. You may reference them, suggest running them, or emit clean Python/JSON payloads compatible with them:\n${toolSummary}`
      );
    }

    const systemInstruction = systemParts.join("\n\n") || undefined;

    // Convert prior messages into Interactions API step replay format
    const inputSteps: Array<Record<string, unknown>> = [];
    for (const msg of messages.slice(-24)) {
      const content = String(msg.content ?? "").slice(0, 32000);
      if (!content.trim()) continue;
      if (msg.role === "assistant") {
        inputSteps.push({
          type: "model_output",
          content: [{ type: "text", text: content }],
        });
      } else if (msg.role === "user") {
        inputSteps.push({
          type: "user_input",
          content: [{ type: "text", text: content }],
        });
      }
    }

    const lastMsg = messages[messages.length - 1];
    if (!lastMsg || lastMsg.role !== "user") {
      res.status(400).json({ error: "Final message must be from the user." });
      return;
    }

    const model = mapCloudModel(body.model);
    const generationConfig: Record<string, unknown> = {};
    const validThinking = new Set(["minimal", "low", "medium", "high"]);
    if (body.thinkingLevel && validThinking.has(body.thinkingLevel)) {
      if (model === "gemini-helium" || body.thinkingLevel !== "minimal") {
        generationConfig.thinking_level = body.thinkingLevel;
      }
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const interactionInput =
        inputSteps.length === 1
          ? String(lastMsg.content ?? "")
          : (inputSteps as never);

      const stream = await ai.interactions.create({
        model,
        input: interactionInput,
        system_instruction: systemInstruction,
        generation_config:
          Object.keys(generationConfig).length > 0
            ? (generationConfig as never)
            : undefined,
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (
          event.event_type === "step.delta" &&
          event.delta &&
          event.delta.type === "text" &&
          event.delta.text
        ) {
          writeEvent({ type: "delta", text: event.delta.text });
        }
      }
      writeEvent({ type: "done" });
      res.end();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to generate cloud response.";
      writeEvent({ type: "error", error: message });
      res.end();
    }
  });

  app.get("/api/hf/search", async (req: Request, res: Response) => {
    const query = String(req.query.q ?? "abliterated qwen")
      .trim()
      .slice(0, 80);
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), 24);

    try {
      const url = `https://huggingface.co/api/models?search=${encodeURIComponent(query)}&sort=downloads&direction=-1&limit=${limit}`;
      const resp = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        res.status(502).json({
          error: `HuggingFace API returned HTTP ${resp.status}.`,
        });
        return;
      }
      const models = (await resp.json()) as Array<Record<string, unknown>>;
      const normalized = models.map((m) => ({
        id: String(m.id ?? ""),
        author: String(m.author ?? String(m.id ?? "").split("/")[0] ?? ""),
        downloads: Number(m.downloads ?? 0),
        likes: Number(m.likes ?? 0),
        pipeline_tag: String(m.pipeline_tag ?? "text-generation"),
        tags: Array.isArray(m.tags) ? m.tags.slice(0, 12).map(String) : [],
        lastModified: String(m.lastModified ?? ""),
        gated: Boolean(m.gated),
      }));
      res.json({ query, results: normalized });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "Unable to reach HuggingFace Hub right now.",
      });
    }
  });

  app.get("/api/hf/model", async (req: Request, res: Response) => {
    const repoId = String(req.query.id ?? "").trim();
    if (!REPO_ID_RE.test(repoId)) {
      res.status(400).json({
        error: "Invalid HuggingFace repository ID (expected owner/model).",
      });
      return;
    }
    try {
      const url = `https://huggingface.co/api/models/${repoId
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
      const resp = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        res.status(resp.status === 404 ? 404 : 502).json({
          error: `HuggingFace returned HTTP ${resp.status} for ${repoId}.`,
        });
        return;
      }
      const m = (await resp.json()) as Record<string, unknown>;
      const siblings = Array.isArray(m.siblings)
        ? (m.siblings as Array<{ rfilename?: string }>)
            .map((s) => String(s.rfilename ?? ""))
            .filter(Boolean)
            .slice(0, 40)
        : [];
      res.json({
        id: String(m.id ?? repoId),
        downloads: Number(m.downloads ?? 0),
        likes: Number(m.likes ?? 0),
        pipeline_tag: String(m.pipeline_tag ?? "text-generation"),
        tags: Array.isArray(m.tags) ? m.tags.slice(0, 20).map(String) : [],
        library_name: String(m.library_name ?? ""),
        lastModified: String(m.lastModified ?? ""),
        files: siblings,
        hasGGUF: siblings.some((f) => f.toLowerCase().endsWith(".gguf")),
        hasMLC:
          String(m.id ?? "").toLowerCase().includes("mlc") ||
          siblings.some((f) => f.includes("mlc-chat-config.json")),
        hasONNX: siblings.some((f) => f.toLowerCase().endsWith(".onnx")),
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "Unable to inspect HuggingFace repository.",
      });
    }
  });

  app.get("/api/market/quote", async (req: Request, res: Response) => {
    const symbol = String(req.query.symbol ?? "NVDA").trim().toUpperCase();
    const range = String(req.query.range ?? "1d").trim();
    const interval = String(req.query.interval ?? "5m").trim();

    if (!isStockSymbol(symbol)) {
      res.status(400).json({ error: "Invalid ticker symbol format." });
      return;
    }

    try {
      const quote = await fetchYahooQuote(symbol, range, interval);
      res.json(quote);
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : `Failed to fetch live quote for ${symbol}.`,
      });
    }
  });

  app.get("/api/market/quotes", async (req: Request, res: Response) => {
    const raw = String(req.query.symbols ?? "NVDA,AAPL,TSLA,SPY,MSFT");
    const symbols = raw
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(isStockSymbol)
      .slice(0, 14);

    if (symbols.length === 0) {
      res.status(400).json({ error: "No valid ticker symbols provided." });
      return;
    }

    const results: YahooQuoteResult[] = [];
    const errors: Array<{ symbol: string; error: string }> = [];

    await Promise.all(
      symbols.map(async (sym) => {
        try {
          const q = await fetchYahooQuote(sym, "1d", "15m");
          results.push(q);
        } catch (err) {
          errors.push({
            symbol: sym,
            error: err instanceof Error ? err.message : "Feed unavailable",
          });
        }
      })
    );

    const order = new Map(symbols.map((s, idx) => [s, idx]));
    results.sort((a, b) => (order.get(a.symbol) ?? 99) - (order.get(b.symbol) ?? 99));

    res.json({ quotes: results, errors, updatedAt: new Date().toISOString() });
  });

  app.post("/api/backtest", async (req: Request, res: Response) => {
    const input = parseBacktestInput(req.body);
    if (!input) {
      res.status(400).json({ error: "Invalid backtest parameters or stock symbol." });
      return;
    }
    try {
      const bars = await fetchYahooHistory(input.symbol, input.startDate, input.endDate);
      if (bars.length < input.strategy.slowPeriod) {
        res.status(422).json({
          error: `Yahoo Finance returned ${bars.length} daily bars; at least ${input.strategy.slowPeriod} are needed for this strategy.`,
        });
        return;
      }
      const result = await runLocalBacktest(input, bars);
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Local stock backtest failed.",
      });
    }
  });

  return app;
}

async function start() {
  const app = createApp();

  if (!isProd) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`CipherLocal AI Suite server listening on http://${HOST}:${PORT}`);
  });
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
