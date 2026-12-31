import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Cpu,
  FolderOpen,
  Lock,
  Menu,
  MessageSquare,
  Plus,
  Puzzle,
  ShieldCheck,
  SlidersHorizontal,
  TerminalSquare,
  TrendingUp,
  X,
} from "lucide-react";
import type {
  ChatMessage,
  ConnectorConfig,
  Conversation,
  EncryptedEnvelope,
  BacktestTrade,
  MarketQuote,
  ModelEntry,
  PaperOrder,
  PaperAutomationSettings,
  PaperPortfolio,
  PluginDefinition,
  PythonRunResult,
  SuiteData,
  SystemPromptPreset,
  VaultMeta,
  ViewId,
  WorkspaceFile,
} from "./types/suite";
import { createInitialSuiteData, DEFAULT_PORTFOLIO } from "./lib/defaults";
import { BUILT_IN_MODELS } from "./lib/models";
import {
  disableVaultEncryption,
  enableVaultEncryption,
  getVaultMeta,
  importEncryptedBackup,
  loadPlainSuiteData,
  saveSuiteData,
  unlockVaultWithPassphrase,
  wipeLocalVault,
  type VaultSession,
} from "./lib/storage";
import { requestPaperTradeSuggestion, streamInference } from "./lib/inference";
import { runPythonCode } from "./lib/pyodide";
import { executePlugin } from "./lib/pluginRunner";
import { isStockSymbol } from "./lib/marketSymbols";
import { ChatView } from "./components/ChatView";
import { ModelsView } from "./components/ModelsView";
import { FilesView } from "./components/FilesView";
import { PromptsView } from "./components/PromptsView";
import { PythonLabView } from "./components/PythonLabView";
import { MarketsView } from "./components/MarketsView";
import { PluginsView } from "./components/PluginsView";
import { VaultView } from "./components/VaultView";
import { BacktestView } from "./components/BacktestView";
import { AutomationView } from "./components/AutomationView";
import { BrokerView } from "./components/BrokerView";

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof MessageSquare }> = [
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "models", label: "Model Hub", icon: Cpu },
  { id: "files", label: "Files", icon: FolderOpen },
  { id: "prompts", label: "System Prompts", icon: SlidersHorizontal },
  { id: "python", label: "Python Lab", icon: TerminalSquare },
  { id: "markets", label: "Market Feeds", icon: TrendingUp },
  { id: "backtest", label: "Backtest", icon: TrendingUp },
  { id: "automation", label: "Automation", icon: TrendingUp },
  { id: "broker", label: "Live Broker", icon: ShieldCheck },
  { id: "plugins", label: "Plugins", icon: Puzzle },
  { id: "vault", label: "Vault", icon: ShieldCheck },
];

const VIEW_TITLES: Record<ViewId, string> = {
  chat: "Chat",
  models: "Model Hub",
  files: "Workspace Files",
  prompts: "System Prompts",
  python: "Python Lab",
  markets: "Stock Market Feeds & Paper Trading",
  backtest: "Stock Backtests",
  automation: "Paper Automation",
  broker: "Robinhood Automation",
  plugins: "Modular Plugins",
  vault: "Encryption Vault",
};

function getPortfolioEquity(
  portfolio: PaperPortfolio,
  quotes: Record<string, MarketQuote>
): number {
  return (
    portfolio.cash +
    portfolio.positions.reduce(
      (total, position) =>
        total + position.shares * (quotes[position.symbol]?.price ?? position.avgCost),
      0
    )
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [locked, setLocked] = useState(false);
  const [unlockPass, setUnlockPass] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [vaultMeta, setVaultMeta] = useState<VaultMeta>({ encrypted: false });
  const [vaultSession, setVaultSession] = useState<VaultSession | null>(null);
  const [data, setData] = useState<SuiteData>(() => createInitialSuiteData());

  const [view, setView] = useState<ViewId>("chat");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const [quotes, setQuotes] = useState<Record<string, MarketQuote>>({});
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [automationStatus, setAutomationStatus] = useState("");

  const [pythonCode, setPythonCode] = useState<string>(
    () => createInitialSuiteData().files[0]?.content ?? 'print("Hello CipherLocal")'
  );
  const automationRunRef = useRef<() => Promise<void>>(async () => {});
  const automationAbortRef = useRef<AbortController | null>(null);
  const automationInFlightRef = useRef(false);
  const automationEnabledRef = useRef(false);
  automationEnabledRef.current = data.settings.paperAutomation.enabled;

  // Hydrate from IndexedDB on boot
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const meta = await getVaultMeta();
        if (!mounted) return;
        setVaultMeta(meta);
        if (meta.encrypted) {
          setLocked(true);
        } else {
          const existing = await loadPlainSuiteData();
          if (!mounted) return;
          if (existing && existing.schemaVersion === 1) {
            const watchlist = existing.settings.watchlist.filter(isStockSymbol);
            const selectedSymbol = isStockSymbol(existing.settings.selectedSymbol)
              ? existing.settings.selectedSymbol
              : watchlist[0] || "NVDA";
            const connectors: ConnectorConfig[] = existing.connectors
              .filter((connector) =>
                ["yahoo_finance", "paper_ledger", "robinhood_paper"].includes(
                  String(connector.provider)
                )
              )
              .map((connector) =>
                String(connector.provider) === "yahoo_finance"
                  ? { ...connector, provider: "yahoo_finance" }
                  : {
                      ...connector,
                      name: "Local Stock Paper Ledger",
                      provider: "paper_ledger",
                      endpointUrl: "indexeddb://local-vault/portfolio",
                      accountLabel: "Local simulated orders only",
                      notes: "Paper orders use current Yahoo Finance quotes and never reach a broker.",
                    }
              );
            const defaultAutomation = createInitialSuiteData().settings.paperAutomation;
            const savedAutomation = existing.settings.paperAutomation;
            const paperAutomation: PaperAutomationSettings = {
              ...defaultAutomation,
              ...savedAutomation,
              symbols: (savedAutomation?.symbols ?? defaultAutomation.symbols).filter(
                isStockSymbol
              ),
            };
            const usesWelcomeDefault = existing.activeConversationId === "conv-welcome";
            const migrated: SuiteData = {
              ...existing,
              connectors,
              settings: {
                ...existing.settings,
                watchlist,
                selectedSymbol,
                activeModelId:
                  usesWelcomeDefault &&
                  ["cloud:gemini-helium", "hf:mlabonne/Qwen2.5-7B-Instruct-abliterated"].includes(
                    existing.settings.activeModelId
                  )
                    ? "ollama:huihui-qwen3.5-4b-abliterated"
                    : existing.settings.activeModelId,
                ollamaModelName:
                  existing.settings.ollamaModelName ===
                  "hf.co/mlabonne/Qwen2.5-7B-Instruct-abliterated"
                    ? "huihui-qwen3.5-4b-abliterated"
                    : existing.settings.ollamaModelName,
                paperAutomation,
              },
              conversations: existing.conversations.map((conversation) =>
                usesWelcomeDefault &&
                conversation.id === "conv-welcome" &&
                ["cloud:gemini-helium", "hf:mlabonne/Qwen2.5-7B-Instruct-abliterated"].includes(
                  conversation.modelId
                )
                  ? {
                      ...conversation,
                      modelId: "ollama:huihui-qwen3.5-4b-abliterated",
                    }
                  : conversation
              ),
            };
            setData(migrated);
            const firstPy = migrated.files.find((f) => f.language === "python");
            if (firstPy) setPythonCode(firstPy.content);
          } else {
            const fresh = createInitialSuiteData();
            setData(fresh);
            await saveSuiteData(fresh, null);
          }
        }
      } catch {
        // fallback cleanly to in-memory starter state
      } finally {
        if (mounted) setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Debounced persistence to IndexedDB (encrypted when vaultSession is present)
  const saveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (booting || locked) return;
    if (vaultMeta.encrypted && !vaultSession) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveSuiteData(data, vaultSession)
        .then((nextMeta) => setVaultMeta(nextMeta))
        .catch(() => {
          // ignore transient storage errors
        });
    }, 350);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [data, booting, locked, vaultMeta.encrypted, vaultSession]);

  const allModels = useMemo(() => {
    const customIds = new Set(BUILT_IN_MODELS.map((m) => m.id));
    const uniqueCustom = data.customModels.filter((m) => !customIds.has(m.id));
    return [...BUILT_IN_MODELS, ...uniqueCustom];
  }, [data.customModels]);

  const activeConversation = useMemo(() => {
    return (
      data.conversations.find((c) => c.id === data.activeConversationId) ??
      data.conversations[0] ??
      null
    );
  }, [data.conversations, data.activeConversationId]);

  const activeModel = useMemo(() => {
    const targetId = activeConversation?.modelId || data.settings.activeModelId;
    return allModels.find((m) => m.id === targetId) ?? allModels[0];
  }, [allModels, activeConversation?.modelId, data.settings.activeModelId]);

  const fetchQuotes = useCallback(async () => {
    const symbols = data.settings.watchlist;
    if (!symbols.length) return;
    setQuotesLoading(true);
    setFeedError(null);
    try {
      const resp = await fetch(
        `/api/market/quotes?symbols=${encodeURIComponent(symbols.join(","))}`
      );
      const payload = (await resp.json()) as {
        quotes?: MarketQuote[];
        errors?: Array<{ symbol: string; error: string }>;
        error?: string;
      };
      if (!resp.ok || payload.error) {
        throw new Error(payload.error || `Market proxy HTTP ${resp.status}`);
      }
      const next: Record<string, MarketQuote> = {};
      for (const q of payload.quotes ?? []) {
        next[q.symbol] = q;
      }
      setQuotes((prev) => ({ ...prev, ...next }));
      if ((payload.errors?.length ?? 0) > 0 && (payload.quotes?.length ?? 0) === 0) {
        setFeedError(`Live market feed unreachable: ${payload.errors?.[0]?.error}`);
      }
    } catch (err) {
      setFeedError(
        err instanceof Error
          ? err.message
          : "Unable to reach live market quote feed."
      );
    } finally {
      setQuotesLoading(false);
    }
  }, [data.settings.watchlist]);

  // Fetch live quotes when entering Markets view for the first time
  const fetchedOnceRef = useRef(false);
  useEffect(() => {
    if (view === "markets" && !fetchedOnceRef.current && !locked && !booting) {
      fetchedOnceRef.current = true;
      fetchQuotes();
    }
  }, [view, locked, booting, fetchQuotes]);

  // Optional 30s auto-refresh
  useEffect(() => {
    if (!data.settings.autoRefreshMarkets || locked) return;
    const id = window.setInterval(() => {
      fetchQuotes();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [data.settings.autoRefreshMarkets, locked, fetchQuotes]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    try {
      const unlocked = await unlockVaultWithPassphrase(unlockPass);
      setData(unlocked.data);
      setVaultSession(unlocked.session);
      setVaultMeta(unlocked.meta);
      setUnlockPass("");
      setLocked(false);
    } catch {
      setUnlockError("Incorrect passphrase or corrupted encrypted vault.");
    }
  };

  const handleNewConversation = () => {
    const id = `conv-${Date.now()}`;
    const now = new Date().toISOString();
    const conv: Conversation = {
      id,
      title: "New Session",
      modelId: data.settings.activeModelId,
      systemPromptId: data.prompts[0]?.id ?? "prompt-default",
      messages: [],
      attachedFileIds: [],
      createdAt: now,
      updatedAt: now,
    };
    setData((prev) => ({
      ...prev,
      conversations: [conv, ...prev.conversations],
      activeConversationId: id,
    }));
    setView("chat");
  };

  const handleDeleteConversation = (id: string) => {
    setData((prev) => {
      const remaining = prev.conversations.filter((c) => c.id !== id);
      if (remaining.length === 0) return prev;
      return {
        ...prev,
        conversations: remaining,
        activeConversationId:
          prev.activeConversationId === id
            ? remaining[0].id
            : prev.activeConversationId,
      };
    });
  };

  const handleSelectModel = (modelId: string) => {
    setData((prev) => ({
      ...prev,
      settings: { ...prev.settings, activeModelId: modelId },
      conversations: prev.conversations.map((c) =>
        c.id === prev.activeConversationId ? { ...c, modelId } : c
      ),
    }));
  };

  const handleSelectPrompt = (promptId: string) => {
    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === prev.activeConversationId ? { ...c, systemPromptId: promptId } : c
      ),
    }));
  };

  const handleToggleAttachFile = (fileId: string) => {
    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) => {
        if (c.id !== prev.activeConversationId) return c;
        const exists = c.attachedFileIds.includes(fileId);
        return {
          ...c,
          attachedFileIds: exists
            ? c.attachedFileIds.filter((id) => id !== fileId)
            : [...c.attachedFileIds, fileId],
        };
      }),
    }));
  };

  const handleRunPython = useCallback(
    async (code: string, onStatus?: (msg: string) => void): Promise<PythonRunResult> => {
      return runPythonCode(code, {
        files: data.files,
        quotes,
        portfolio: data.portfolio,
        onStatus,
      });
    },
    [data.files, quotes, data.portfolio]
  );

  const handleSendMessage = async (text: string) => {
    if (!activeConversation || isStreaming) return;
    const convId = activeConversation.id;
    const now = new Date().toISOString();

    const attachedFiles = data.files.filter((f) =>
      activeConversation.attachedFileIds.includes(f.id)
    );
    const activePrompt = data.prompts.find(
      (p) => p.id === activeConversation.systemPromptId
    );
    const enabledPlugins = data.plugins.filter((p) => p.enabled);

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: now,
      attachedFileNames: attachedFiles.map((f) => f.name),
    };
    const assistantMsgId = `msg-a-${Date.now() + 1}`;
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      timestamp: now,
      modelName: activeModel.name,
      backend: activeModel.backend,
    };

    const nextHistory = [...activeConversation.messages, userMsg];
    const shouldRename =
      activeConversation.messages.length === 0 ||
      activeConversation.title === "New Session";

    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === convId
          ? {
              ...c,
              title: shouldRename
                ? text.slice(0, 44) + (text.length > 44 ? "..." : "")
                : c.title,
              messages: [...c.messages, userMsg, assistantMsg],
              updatedAt: now,
            }
          : c
      ),
    }));

    setIsStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let accumulated = "";
      await streamInference({
        model: activeModel,
        messages: nextHistory,
        systemPrompt: activePrompt?.content ?? "",
        attachedFiles,
        enabledPlugins,
        thinkingLevel: activePrompt?.thinkingLevel ?? data.settings.thinkingLevel,
        ollamaEndpoint: data.settings.ollamaEndpoint,
        ollamaModelName: data.settings.ollamaModelName,
        signal: controller.signal,
        onDelta: (delta) => {
          accumulated += delta;
          setData((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, content: accumulated } : m
                    ),
                    updatedAt: new Date().toISOString(),
                  }
                : c
            ),
          }));
        },
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        const message =
          err instanceof Error ? err.message : "Inference request failed.";
        setData((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, content: message, error: true }
                      : m
                  ),
                }
              : c
          ),
        }));
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleQuickRunPlugin = async (pluginId: string) => {
    const plugin = data.plugins.find((p) => p.id === pluginId);
    if (!plugin || !activeConversation) return;
    const defaults: Record<string, unknown> = {};
    for (const [k, spec] of Object.entries(plugin.parametersSchema ?? {})) {
      defaults[k] = spec.default ?? "";
    }
    const res = await executePlugin(plugin, defaults, {
      files: data.files,
      portfolio: data.portfolio,
      quotesCache: quotes,
    });
    const content = res.ok
      ? `Executed plugin **\`${plugin.name}\`** (${res.durationMs} ms):\n\n\`\`\`json\n${JSON.stringify(res.output, null, 2)}\n\`\`\``
      : `Plugin **\`${plugin.name}\`** failed: ${res.error}`;

    const msg: ChatMessage = {
      id: `msg-p-${Date.now()}`,
      role: "assistant",
      content,
      timestamp: new Date().toISOString(),
      modelName: `Plugin · ${plugin.name}`,
      backend: "cloud",
      error: !res.ok,
    };
    setData((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === prev.activeConversationId
          ? { ...c, messages: [...c.messages, msg], updatedAt: msg.timestamp }
          : c
      ),
    }));
  };

  const handleSaveFile = (file: WorkspaceFile) => {
    setData((prev) => ({
      ...prev,
      files: prev.files.map((f) => (f.id === file.id ? file : f)),
    }));
  };

  const handleCreateFile = (
    name: string,
    language: WorkspaceFile["language"],
    content = ""
  ): WorkspaceFile => {
    const created: WorkspaceFile = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      path: `/workspace/${name}`,
      language,
      content,
      sizeBytes: new Blob([content]).size,
      updatedAt: new Date().toISOString(),
    };
    setData((prev) => ({ ...prev, files: [created, ...prev.files] }));
    return created;
  };

  const handlePlaceOrder = (order: {
    symbol: string;
    side: "buy" | "sell";
    orderType: "market" | "limit";
    qty: number;
    limitPrice?: number;
    priceOverride?: number;
  }): { ok: boolean; error?: string } => {
    const sym = order.symbol.toUpperCase();
    const quote = quotes[sym];
    const execPrice =
      order.orderType === "limit" && order.limitPrice && order.limitPrice > 0
        ? order.limitPrice
        : order.priceOverride ?? quote?.price ?? 0;

    if (!Number.isFinite(execPrice) || execPrice <= 0 || !Number.isFinite(order.qty) || order.qty <= 0) {
      return { ok: false, error: "Refresh live quotes or specify a valid limit price." };
    }

    const total = order.qty * execPrice;
    const currentPos = data.portfolio.positions.find((p) => p.symbol === sym);

    if (order.side === "buy" && total > data.portfolio.cash) {
      return { ok: false, error: "Insufficient buying power in paper account." };
    }
    if (order.side === "sell" && (!currentPos || currentPos.shares < order.qty)) {
      return { ok: false, error: `Insufficient ${sym} shares to sell.` };
    }

    const newOrder: PaperOrder = {
      id: `ord-${Date.now()}`,
      symbol: sym,
      side: order.side,
      orderType: order.orderType,
      qty: order.qty,
      price: execPrice,
      total,
      status: "filled",
      createdAt: new Date().toISOString(),
    };

    setData((prev) => {
      let nextCash = prev.portfolio.cash;
      let nextPositions = [...prev.portfolio.positions];
      const idx = nextPositions.findIndex((p) => p.symbol === sym);

      if (order.side === "buy") {
        nextCash -= total;
        if (idx >= 0) {
          const existing = nextPositions[idx];
          const newShares = existing.shares + order.qty;
          const newAvg =
            (existing.shares * existing.avgCost + total) / newShares;
          nextPositions[idx] = { symbol: sym, shares: newShares, avgCost: newAvg };
        } else {
          nextPositions.push({ symbol: sym, shares: order.qty, avgCost: execPrice });
        }
      } else {
        nextCash += total;
        const existing = nextPositions[idx];
        const remaining = existing.shares - order.qty;
        if (remaining <= 0.00001) {
          nextPositions = nextPositions.filter((p) => p.symbol !== sym);
        } else {
          nextPositions[idx] = { ...existing, shares: remaining };
        }
      }

      return {
        ...prev,
        portfolio: {
          ...prev.portfolio,
          cash: nextCash,
          positions: nextPositions,
          orders: [newOrder, ...prev.portfolio.orders].slice(0, 100),
        },
      };
    });

    return { ok: true };
  };

  const handleApplyBacktestTrade = (trade: BacktestTrade) => {
    if (!quotes[trade.symbol]) {
      return {
        ok: false,
        error: `Refresh the live quote for ${trade.symbol} before applying this paper order.`,
      };
    }
    return handlePlaceOrder({
      symbol: trade.symbol,
      side: trade.side,
      orderType: "market",
      qty: trade.qty,
    });
  };

  const handleUpdatePaperAutomation = (paperAutomation: PaperAutomationSettings) => {
    setData((prev) => ({
      ...prev,
      settings: { ...prev.settings, paperAutomation },
    }));
  };

  const handleTogglePaperAutomation = (enabled: boolean) => {
    const config = data.settings.paperAutomation;
    const today = new Date().toISOString().slice(0, 10);
    if (enabled && config.haltedDate === today) {
      setAutomationStatus("Daily loss limit was reached. Automation can restart tomorrow.");
      return;
    }
    if (enabled && (!config.symbols.length || !config.symbols.some(isStockSymbol))) {
      setAutomationStatus("Select at least one allowed stock before starting.");
      return;
    }
    if (enabled && (activeModel.backend !== "ollama" || activeModel.family !== "Qwen")) {
      setAutomationStatus("Select a local Ollama Qwen model before starting.");
      return;
    }

    automationEnabledRef.current = enabled;
    if (!enabled) automationAbortRef.current?.abort();
    handleUpdatePaperAutomation({
      ...config,
      enabled,
      dayStartDate: enabled ? today : config.dayStartDate,
      dayStartEquity: enabled ? null : config.dayStartEquity,
    });
    setAutomationStatus(
      enabled
        ? "Automation started. Local Qwen checks the allowlist every five minutes."
        : "Automation stopped. No further paper orders will be placed."
    );
  };

  const runPaperAutomationCycle = async () => {
    if (!automationEnabledRef.current || automationInFlightRef.current) return;
    automationInFlightRef.current = true;
    const controller = new AbortController();
    automationAbortRef.current = controller;
    const config = data.settings.paperAutomation;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (config.haltedDate === today) {
        automationEnabledRef.current = false;
        handleUpdatePaperAutomation({ ...config, enabled: false });
        setAutomationStatus("Daily loss limit was reached. Automation is halted until tomorrow.");
        return;
      }

      const symbols = config.symbols
        .filter((symbol) => isStockSymbol(symbol) && data.settings.watchlist.includes(symbol))
        .slice(0, 10);
      if (symbols.length === 0) {
        setAutomationStatus("No allowlisted stocks are currently in the watchlist.");
        return;
      }
      if (activeModel.backend !== "ollama" || activeModel.family !== "Qwen") {
        setAutomationStatus("Automation paused: select a local Ollama Qwen model.");
        return;
      }

      const marketSymbols = [...new Set([
        ...symbols,
        ...data.portfolio.positions.map((position) => position.symbol).filter(isStockSymbol),
      ])].slice(0, 14);
      const response = await fetch(
        `/api/market/quotes?symbols=${encodeURIComponent(marketSymbols.join(","))}`,
        { signal: controller.signal }
      );
      const marketData = (await response.json()) as {
        quotes?: MarketQuote[];
        errors?: Array<{ symbol: string; error: string }>;
        error?: string;
      };
      if (!response.ok || marketData.error) {
        throw new Error(marketData.error || `Market quote request failed (HTTP ${response.status}).`);
      }
      const freshQuotes = Object.fromEntries(
        (marketData.quotes ?? []).map((quote) => [quote.symbol, quote])
      ) as Record<string, MarketQuote>;
      if (Object.keys(freshQuotes).length === 0) {
        throw new Error(marketData.errors?.[0]?.error || "No current quotes for the automation allowlist.");
      }
      setQuotes((previous) => ({ ...previous, ...freshQuotes }));
      if (!automationEnabledRef.current) return;

      const equity = getPortfolioEquity(data.portfolio, { ...quotes, ...freshQuotes });
      let baseline = config.dayStartEquity;
      if (config.dayStartDate !== today || !Number.isFinite(baseline)) {
        baseline = equity;
        handleUpdatePaperAutomation({
          ...config,
          dayStartDate: today,
          dayStartEquity: baseline,
          haltedDate: null,
        });
      }
      if (baseline !== null && baseline - equity >= config.maxDailyLossUsd) {
        automationEnabledRef.current = false;
        handleUpdatePaperAutomation({
          ...config,
          enabled: false,
          dayStartDate: today,
          dayStartEquity: baseline,
          haltedDate: today,
        });
        setAutomationStatus(
          `Daily loss limit reached (${(baseline - equity).toFixed(2)} USD). Automation halted for today.`
        );
        return;
      }

      const suggestion = await requestPaperTradeSuggestion({
        model: activeModel,
        ollamaEndpoint: data.settings.ollamaEndpoint,
        ollamaModelName: data.settings.ollamaModelName,
        symbols,
        quotes: freshQuotes,
        portfolio: data.portfolio,
        maxOrderUsd: config.maxOrderUsd,
        signal: controller.signal,
      });
      if (!automationEnabledRef.current) return;
      if (suggestion.action === "hold") {
        setAutomationStatus(`Local Qwen chose to hold. Checked ${symbols.join(", ")}.`);
        return;
      }

      const quote = freshQuotes[suggestion.symbol];
      if (!quote || quote.price <= 0) {
        setAutomationStatus(`No current ${suggestion.symbol} quote; no paper order was made.`);
        return;
      }
      const position = data.portfolio.positions.find(
        (item) => item.symbol === suggestion.symbol
      );
      if (suggestion.action === "buy" && position) {
        setAutomationStatus(`${suggestion.symbol} is already held; no additional buy was made.`);
        return;
      }
      if (suggestion.action === "sell" && !position) {
        setAutomationStatus(`${suggestion.symbol} is not held; no sell order was made.`);
        return;
      }
      const maxShares = config.maxOrderUsd / quote.price;
      const shares =
        suggestion.action === "sell" && position
          ? Math.min(suggestion.shares, position.shares, maxShares)
          : Math.min(suggestion.shares, maxShares);
      if (shares <= 0) {
        setAutomationStatus("Suggested order was smaller than the allowed share size.");
        return;
      }
      const placed = handlePlaceOrder({
        symbol: suggestion.symbol,
        side: suggestion.action,
        orderType: "market",
        qty: shares,
        priceOverride: quote.price,
      });
      setAutomationStatus(
        placed.ok
          ? `Paper ${suggestion.action} placed: ${shares.toFixed(4)} ${suggestion.symbol} at $${quote.price.toFixed(2)}.`
          : `Paper order rejected: ${placed.error}`
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      setAutomationStatus(err instanceof Error ? err.message : "Paper automation cycle failed.");
    } finally {
      automationInFlightRef.current = false;
      if (automationAbortRef.current === controller) automationAbortRef.current = null;
    }
  };

  automationRunRef.current = runPaperAutomationCycle;

  useEffect(() => {
    if (!data.settings.paperAutomation.enabled || booting || locked) return;
    void automationRunRef.current();
    const timer = window.setInterval(() => {
      void automationRunRef.current();
    }, 5 * 60 * 1000);
    return () => {
      window.clearInterval(timer);
      automationAbortRef.current?.abort();
    };
  }, [data.settings.paperAutomation.enabled, booting, locked]);

  if (booting) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0B0D11] text-sm text-[#98A2B3]">
        Opening CipherLocal workspace...
      </div>
    );
  }

  // Unlock screen shown only when user explicitly enabled & locked their E2E encrypted vault
  if (locked) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0B0D11] p-6">
        <div className="w-full max-w-md rounded-lg border border-white/[0.1] bg-[#11141B] p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[#F3F6FA]">
                Unlock Encrypted Vault
              </h1>
              <p className="text-xs text-[#98A2B3]">
                Fingerprint: <span className="font-mono">{vaultMeta.fingerprint ?? "AES-256-GCM"}</span>
              </p>
            </div>
          </div>

          <form onSubmit={handleUnlock} className="mt-5 space-y-3">
            <input
              type="password"
              autoFocus
              value={unlockPass}
              onChange={(e) => setUnlockPass(e.target.value)}
              placeholder="Enter vault passphrase"
              className="w-full rounded-md border border-white/[0.12] bg-[#0B0D11] px-3 py-2.5 text-sm text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
            {unlockError && (
              <p className="text-xs text-red-400">{unlockError}</p>
            )}
            <button
              type="submit"
              className="w-full rounded-md bg-emerald-500 py-2.5 text-xs font-semibold text-[#062118] hover:bg-emerald-400 cursor-pointer"
            >
              Decrypt & Open Suite
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#0B0D11] text-[#E6E9EF]">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {view === "broker" && <BrokerView />}

      {/* Primary Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-white/[0.08] bg-[#0E1117] transition-transform md:static md:translate-x-0 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[52px] items-center justify-between border-b border-white/[0.08] px-4">
          <span className="font-display text-[15px] font-bold tracking-tight text-[#F3F6FA] whitespace-nowrap">
            CipherLocal
          </span>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded p-1 text-[#98A2B3] md:hidden cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-0.5">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setView(id);
                  setMobileNavOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-[#1A202C] text-[#F3F6FA]"
                    : "text-[#98A2B3] hover:bg-white/[0.04] hover:text-[#E6E9EF]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-emerald-400" : "text-[#667085]"
                  }`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.08] p-3.5 text-xs">
          <div className="text-[11px] text-[#667085]">Encryption</div>
          <button
            type="button"
            onClick={() => setView("vault")}
            className="mt-1 flex w-full items-center justify-between text-left hover:text-[#F3F6FA] cursor-pointer"
          >
            <span
              className={
                vaultMeta.encrypted ? "text-emerald-400 font-medium" : "text-[#98A2B3]"
              }
            >
              {vaultMeta.encrypted ? "AES-256-GCM Active" : "Unencrypted Local"}
            </span>
            <Lock className="h-3.5 w-3.5 text-[#667085]" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean 3-Zone Header */}
        <header className="flex h-[52px] shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0B0D11] px-4 md:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="rounded p-1.5 text-[#98A2B3] hover:bg-white/[0.06] md:hidden cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-[14px] font-semibold text-[#F3F6FA] whitespace-nowrap">
              {VIEW_TITLES[view]}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {vaultMeta.encrypted && (
              <button
                type="button"
                onClick={() => {
                  setVaultSession(null);
                  setLocked(true);
                }}
                className="flex items-center gap-1.5 rounded-md border border-white/[0.1] px-2.5 py-1.5 text-xs font-medium text-[#CBD2DF] hover:bg-white/[0.06] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Lock</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleNewConversation}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#062118] hover:bg-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Chat</span>
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="min-h-0 flex-1 overflow-hidden">
          {view === "chat" && (
            <ChatView
              conversations={data.conversations}
              activeConversation={activeConversation}
              models={allModels}
              activeModel={activeModel}
              prompts={data.prompts}
              files={data.files}
              plugins={data.plugins}
              isStreaming={isStreaming}
              onSelectConversation={(id) =>
                setData((prev) => ({ ...prev, activeConversationId: id }))
              }
              onNewConversation={handleNewConversation}
              onDeleteConversation={handleDeleteConversation}
              onSelectModel={handleSelectModel}
              onSelectPrompt={handleSelectPrompt}
              onToggleAttachFile={handleToggleAttachFile}
              onSendMessage={handleSendMessage}
              onStopStreaming={() => {
                abortRef.current?.abort();
                setIsStreaming(false);
              }}
              onRunPython={(code) => handleRunPython(code)}
              onQuickRunPlugin={handleQuickRunPlugin}
            />
          )}

          {view === "models" && (
            <ModelsView
              models={allModels}
              activeModelId={activeModel.id}
              ollamaEndpoint={data.settings.ollamaEndpoint}
              ollamaModelName={data.settings.ollamaModelName}
              onSelectModel={handleSelectModel}
              onAddCustomModel={(model: ModelEntry) =>
                setData((prev) => ({
                  ...prev,
                  customModels: [
                    model,
                    ...prev.customModels.filter((m) => m.id !== model.id),
                  ],
                }))
              }
              onRemoveCustomModel={(id) =>
                setData((prev) => ({
                  ...prev,
                  customModels: prev.customModels.filter((m) => m.id !== id),
                }))
              }
              onUpdateOllamaConfig={(endpoint, modelName) =>
                setData((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    ollamaEndpoint: endpoint,
                    ollamaModelName: modelName,
                  },
                }))
              }
            />
          )}

          {view === "files" && (
            <FilesView
              files={data.files}
              attachedFileIds={activeConversation?.attachedFileIds ?? []}
              onSaveFile={handleSaveFile}
              onCreateFile={handleCreateFile}
              onDeleteFile={(id) =>
                setData((prev) => ({
                  ...prev,
                  files: prev.files.filter((f) => f.id !== id),
                  conversations: prev.conversations.map((c) => ({
                    ...c,
                    attachedFileIds: c.attachedFileIds.filter((fid) => fid !== id),
                  })),
                }))
              }
              onToggleAttachToChat={handleToggleAttachFile}
              onRunFileInPython={(file) => {
                setPythonCode(file.content);
                setView("python");
              }}
            />
          )}

          {view === "prompts" && (
            <PromptsView
              prompts={data.prompts}
              activePromptId={
                activeConversation?.systemPromptId ?? data.prompts[0]?.id ?? ""
              }
              onSavePrompt={(preset: SystemPromptPreset) =>
                setData((prev) => ({
                  ...prev,
                  prompts: prev.prompts.map((p) =>
                    p.id === preset.id ? preset : p
                  ),
                }))
              }
              onCreatePrompt={() => {
                const created: SystemPromptPreset = {
                  id: `prompt-${Date.now()}`,
                  name: "Custom System Prompt",
                  category: "Custom",
                  content:
                    "Write clear, structured responses tailored to this local workspace.",
                  thinkingLevel: "medium",
                  updatedAt: new Date().toISOString(),
                };
                setData((prev) => ({
                  ...prev,
                  prompts: [...prev.prompts, created],
                }));
                return created;
              }}
              onDeletePrompt={(id) =>
                setData((prev) => ({
                  ...prev,
                  prompts: prev.prompts.filter((p) => p.id !== id),
                }))
              }
              onApplyToChat={(id) => {
                handleSelectPrompt(id);
                setView("chat");
              }}
            />
          )}

          {view === "python" && (
            <PythonLabView
              code={pythonCode}
              onChangeCode={setPythonCode}
              files={data.files}
              quotes={quotes}
              portfolio={data.portfolio}
              onRunPython={handleRunPython}
              onSaveToWorkspace={(name, content) => {
                const existing = data.files.find((f) => f.name === name);
                if (existing) {
                  handleSaveFile({
                    ...existing,
                    content,
                    sizeBytes: new Blob([content]).size,
                    updatedAt: new Date().toISOString(),
                  });
                } else {
                  handleCreateFile(name, "python", content);
                }
              }}
            />
          )}

          {view === "markets" && (
            <MarketsView
              quotes={quotes}
              watchlist={data.settings.watchlist}
              selectedSymbol={data.settings.selectedSymbol}
              portfolio={data.portfolio}
              connectors={data.connectors}
              loading={quotesLoading}
              feedError={feedError}
              autoRefresh={data.settings.autoRefreshMarkets}
              onRefresh={fetchQuotes}
              onToggleAutoRefresh={() =>
                setData((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    autoRefreshMarkets: !prev.settings.autoRefreshMarkets,
                  },
                }))
              }
              onSelectSymbol={(sym) =>
                setData((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, selectedSymbol: sym },
                }))
              }
              onAddTicker={(sym) =>
                setData((prev) => {
                  const clean = sym.trim().toUpperCase();
                  if (!clean || prev.settings.watchlist.includes(clean)) return prev;
                  return {
                    ...prev,
                    settings: {
                      ...prev.settings,
                      watchlist: [...prev.settings.watchlist, clean],
                      selectedSymbol: clean,
                    },
                  };
                })
              }
              onRemoveTicker={(sym) =>
                setData((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    watchlist: prev.settings.watchlist.filter((t) => t !== sym),
                    paperAutomation: {
                      ...prev.settings.paperAutomation,
                      symbols: prev.settings.paperAutomation.symbols.filter((t) => t !== sym),
                    },
                  },
                }))
              }
              onPlaceOrder={handlePlaceOrder}
              onUpdateConnector={(conn: ConnectorConfig) =>
                setData((prev) => ({
                  ...prev,
                  connectors: prev.connectors.map((c) =>
                    c.id === conn.id ? conn : c
                  ),
                }))
              }
              onResetPortfolio={() =>
                setData((prev) => ({ ...prev, portfolio: DEFAULT_PORTFOLIO }))
              }
            />
          )}

          {view === "backtest" && (
            <BacktestView
              defaultSymbol={data.settings.selectedSymbol}
              onApplyTrade={handleApplyBacktestTrade}
            />
          )}

          {view === "automation" && (
            <AutomationView
              settings={data.settings.paperAutomation}
              watchlist={data.settings.watchlist}
              activeModel={activeModel}
              status={automationStatus}
              onChange={handleUpdatePaperAutomation}
              onToggle={handleTogglePaperAutomation}
              onRunNow={() => void automationRunRef.current()}
            />
          )}

          {view === "plugins" && (
            <PluginsView
              plugins={data.plugins}
              files={data.files}
              portfolio={data.portfolio}
              quotes={quotes}
              onSavePlugin={(plugin: PluginDefinition) =>
                setData((prev) => ({
                  ...prev,
                  plugins: prev.plugins.map((p) =>
                    p.id === plugin.id ? plugin : p
                  ),
                }))
              }
              onCreatePlugin={() => {
                const created: PluginDefinition = {
                  id: `plugin-${Date.now()}`,
                  name: "custom_tool",
                  version: "1.0.0",
                  category: "Custom",
                  description: "Describe what this custom modular tool computes.",
                  enabled: true,
                  builtIn: false,
                  parametersSchema: {
                    input: { type: "string", description: "Sample input", default: "hello" },
                  },
                  handlerCode: `return { received: params.input || "", files: ctx.listFiles().length, timestamp: new Date().toISOString() };`,
                };
                setData((prev) => ({ ...prev, plugins: [...prev.plugins, created] }));
                return created;
              }}
              onDeletePlugin={(id) =>
                setData((prev) => ({
                  ...prev,
                  plugins: prev.plugins.filter((p) => p.id !== id),
                }))
              }
              onImportPlugin={(plugin) =>
                setData((prev) => ({ ...prev, plugins: [...prev.plugins, plugin] }))
              }
            />
          )}

          {view === "vault" && (
            <VaultView
              vaultMeta={vaultMeta}
              hasActiveSession={Boolean(vaultSession)}
              suiteData={data}
              onEnableEncryption={async (passphrase) => {
                const res = await enableVaultEncryption(data, passphrase);
                setVaultSession(res.session);
                setVaultMeta(res.meta);
              }}
              onDisableEncryption={async () => {
                const meta = await disableVaultEncryption(data);
                setVaultSession(null);
                setVaultMeta(meta);
              }}
              onLockVault={() => {
                setVaultSession(null);
                setLocked(true);
              }}
              onImportBackup={async (env: EncryptedEnvelope, pass: string) => {
                const res = await importEncryptedBackup(env, pass);
                setData(res.data);
                setVaultSession(res.session);
                setVaultMeta(res.meta);
              }}
              onWipeVault={async () => {
                await wipeLocalVault();
                const fresh = createInitialSuiteData();
                setData(fresh);
                setVaultSession(null);
                setVaultMeta({ encrypted: false });
                await saveSuiteData(fresh, null);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
