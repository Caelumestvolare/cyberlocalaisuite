export type ViewId =
  | "chat"
  | "models"
  | "files"
  | "prompts"
  | "python"
  | "markets"
  | "backtest"
  | "automation"
  | "broker"
  | "plugins"
  | "vault";

export type InferenceBackend = "cloud" | "webgpu" | "ollama";

export interface ModelEntry {
  id: string;
  name: string;
  family: "Gemini" | "Qwen" | "Llama" | "DeepSeek" | "Custom";
  backend: InferenceBackend;
  hfRepo?: string;
  webllmId?: string;
  quant?: string;
  params: string;
  contextLength: string;
  vramGb: number;
  abliterated?: boolean;
  description: string;
  tags: string[];
}

export interface WebGPUInfo {
  supported: boolean;
  adapterName: string;
  vendor: string;
  maxBufferMb: number;
  hasF16: boolean;
  error?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  modelName?: string;
  backend?: InferenceBackend;
  attachedFileNames?: string[];
  error?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  modelId: string;
  systemPromptId: string;
  customSystemPrompt?: string;
  messages: ChatMessage[];
  attachedFileIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceFile {
  id: string;
  name: string;
  path: string;
  language: "markdown" | "python" | "json" | "csv" | "text" | "javascript";
  content: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface SystemPromptPreset {
  id: string;
  name: string;
  category: "General" | "Quant" | "Coding" | "Research" | "Custom";
  content: string;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  updatedAt: string;
}

export interface MarketQuote {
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
  source: string;
}

export interface PaperPosition {
  symbol: string;
  shares: number;
  avgCost: number;
}

export interface PaperOrder {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  orderType: "market" | "limit";
  qty: number;
  price: number;
  total: number;
  status: "filled" | "pending";
  createdAt: string;
}

export interface PaperPortfolio {
  cash: number;
  startingCash: number;
  positions: PaperPosition[];
  orders: PaperOrder[];
}

export interface ConnectorConfig {
  id: string;
  name: string;
  provider: "paper_ledger" | "yahoo_finance";
  enabled: boolean;
  endpointUrl: string;
  accountLabel: string;
  notes: string;
  lastCheckedAt?: string;
}

export interface PluginDefinition {
  id: string;
  name: string;
  version: string;
  category: "Trading" | "Data" | "Files" | "Utility" | "Crypto" | "Custom";
  description: string;
  enabled: boolean;
  builtIn: boolean;
  parametersSchema: Record<string, { type: string; description: string; default?: string | number | boolean }>;
  handlerCode: string;
}

export interface SuiteSettings {
  activeModelId: string;
  ollamaEndpoint: string;
  ollamaModelName: string;
  paperAutomation: PaperAutomationSettings;
  thinkingLevel: "minimal" | "low" | "medium" | "high";
  autoRefreshMarkets: boolean;
  watchlist: string[];
  selectedSymbol: string;
}

export interface PaperAutomationSettings {
  enabled: boolean;
  symbols: string[];
  maxOrderUsd: number;
  maxDailyLossUsd: number;
  dayStartDate: string | null;
  dayStartEquity: number | null;
  haltedDate: string | null;
}

export interface SuiteData {
  conversations: Conversation[];
  activeConversationId: string;
  files: WorkspaceFile[];
  prompts: SystemPromptPreset[];
  customModels: ModelEntry[];
  connectors: ConnectorConfig[];
  portfolio: PaperPortfolio;
  plugins: PluginDefinition[];
  settings: SuiteSettings;
  schemaVersion: number;
}

export interface EncryptedEnvelope {
  version: 1;
  algorithm: "AES-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  fingerprint: string;
  updatedAt: string;
}

export interface VaultMeta {
  encrypted: boolean;
  fingerprint?: string;
  updatedAt?: string;
  salt?: string;
  iterations?: number;
}

export interface PythonRunResult {
  stdout: string;
  stderr: string;
  result?: string;
  durationMs: number;
  error?: string;
}

export interface BacktestTrade {
  symbol: string;
  side: "buy" | "sell";
  date: string;
  qty: number;
  price: number;
  value: number;
}

export interface BacktestResult {
  symbol: string;
  startDate: string;
  endDate: string;
  startingCash: number;
  endingValue: number;
  returnPct: number;
  maxDrawdownPct: number;
  strategy: {
    name: "sma_crossover";
    fastPeriod: number;
    slowPeriod: number;
    stake: number;
  };
  trades: BacktestTrade[];
}
