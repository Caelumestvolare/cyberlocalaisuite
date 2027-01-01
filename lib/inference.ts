import type {
  ChatMessage,
  ModelEntry,
  MarketQuote,
  PaperPortfolio,
  PluginDefinition,
  WorkspaceFile,
} from "../types/suite";
import { isStockSymbol } from "./marketSymbols";

export interface StreamInferenceOptions {
  model: ModelEntry;
  messages: ChatMessage[];
  systemPrompt: string;
  attachedFiles: WorkspaceFile[];
  enabledPlugins: PluginDefinition[];
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  ollamaEndpoint: string;
  ollamaModelName: string;
  onDelta: (text: string) => void;
  signal?: AbortSignal;
}

interface WebLLMEngineLike {
  chat: {
    completions: {
      create: (opts: Record<string, unknown>) => Promise<
        AsyncIterable<{
          choices?: Array<{ delta?: { content?: string } }>;
        }>
      >;
    };
  };
  unload?: () => Promise<void>;
}

let cachedWebLLMEngine: WebLLMEngineLike | null = null;
let cachedWebLLMModelId: string | null = null;

export function getLoadedWebLLMModelId(): string | null {
  return cachedWebLLMModelId;
}

export async function loadWebLLMModel(
  webllmModelId: string,
  onProgress: (text: string, progress: number) => void
): Promise<void> {
  if (cachedWebLLMEngine && cachedWebLLMModelId === webllmModelId) {
    onProgress(`Model ${webllmModelId} is ready in WebGPU memory.`, 1);
    return;
  }

  onProgress("Loading WebLLM browser runtime...", 0.05);

  // Dynamically import from ESM CDN so initial Vite bundle stays lightweight
  const webllmUrl = "https://esm.run/@mlc-ai/web-llm";
  const webllm = (await import(/* @vite-ignore */ webllmUrl)) as {
    CreateMLCEngine: (
      modelId: string,
      opts: { initProgressCallback: (report: { text?: string; progress?: number }) => void }
    ) => Promise<WebLLMEngineLike>;
  };

  if (cachedWebLLMEngine?.unload) {
    try {
      await cachedWebLLMEngine.unload();
    } catch {
      // Ignore cleanup errors
    }
  }

  const engine = await webllm.CreateMLCEngine(webllmModelId, {
    initProgressCallback: (report) => {
      onProgress(
        report.text || "Initializing WebGPU shaders...",
        typeof report.progress === "number" ? report.progress : 0.25
      );
    },
  });

  cachedWebLLMEngine = engine;
  cachedWebLLMModelId = webllmModelId;
  onProgress(`Loaded ${webllmModelId} on WebGPU.`, 1);
}

export async function unloadWebLLMModel(): Promise<void> {
  if (cachedWebLLMEngine?.unload) {
    await cachedWebLLMEngine.unload();
  }
  cachedWebLLMEngine = null;
  cachedWebLLMModelId = null;
}

function buildCombinedSystemPrompt(
  systemPrompt: string,
  attachedFiles: WorkspaceFile[],
  enabledPlugins: PluginDefinition[]
): string {
  const parts: string[] = [];
  if (systemPrompt.trim()) parts.push(systemPrompt.trim());
  if (attachedFiles.length > 0) {
    parts.push(
      "Workspace Files:\n" +
        attachedFiles
          .map((f) => `--- ${f.name} ---\n${f.content.slice(0, 12000)}`)
          .join("\n\n")
    );
  }
  if (enabledPlugins.length > 0) {
    parts.push(
      "Available Local Plugins:\n" +
        enabledPlugins
          .map((p) => `- ${p.name}: ${p.description}`)
          .join("\n")
    );
  }
  return parts.join("\n\n");
}

export async function streamInference(opts: StreamInferenceOptions): Promise<void> {
  const {
    model,
    messages,
    systemPrompt,
    attachedFiles,
    enabledPlugins,
    thinkingLevel,
    ollamaEndpoint,
    ollamaModelName,
    onDelta,
    signal,
  } = opts;

  if (model.backend === "cloud") {
    const cloudModelId = model.id.replace(/^cloud:/, "");
    const resp = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        model: cloudModelId,
        systemPrompt,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        attachedFiles: attachedFiles.map((f) => ({
          name: f.name,
          content: f.content,
        })),
        enabledPlugins: enabledPlugins.map((p) => ({
          name: p.name,
          description: p.description,
          parameters: p.parametersSchema,
        })),
        thinkingLevel,
      }),
    });

    if (!resp.ok) {
      let errMsg = `Cloud API error (HTTP ${resp.status})`;
      try {
        const json = (await resp.json()) as { error?: string };
        if (json.error) errMsg = json.error;
      } catch {
        // fallback
      }
      throw new Error(errMsg);
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      throw new Error("No readable stream returned from cloud backend.");
    }
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;
        let event: { type?: string; text?: string; error?: string };
        try {
          event = JSON.parse(jsonStr) as {
            type?: string;
            text?: string;
            error?: string;
          };
        } catch {
          continue;
        }
        if (event.type === "delta" && event.text) {
          onDelta(event.text);
        } else if (event.type === "error") {
          throw new Error(event.error || "Cloud generation failed.");
        }
      }
    }
    return;
  }

  if (model.backend === "webgpu") {
    const targetId = model.webllmId || model.id.replace(/^webgpu:/, "");
    if (!cachedWebLLMEngine || cachedWebLLMModelId !== targetId) {
      throw new Error(
        `WebGPU model "${model.name}" is not loaded yet. Open Model Hub and click "Load in WebGPU" first, or switch to Cloud / Ollama.`
      );
    }
    const combinedSystem = buildCombinedSystemPrompt(
      systemPrompt,
      attachedFiles,
      enabledPlugins
    );
    const formatted = [
      ...(combinedSystem ? [{ role: "system", content: combinedSystem }] : []),
      ...messages.slice(-16).map((m) => ({ role: m.role, content: m.content })),
    ];
    const chunks = await cachedWebLLMEngine.chat.completions.create({
      messages: formatted,
      stream: true,
    });
    for await (const chunk of chunks) {
      if (signal?.aborted) break;
      const text = chunk.choices?.[0]?.delta?.content;
      if (text) onDelta(text);
    }
    return;
  }

  // Ollama / Local OpenAI-compatible endpoint (ideal for HuggingFace abliterated Qwen & Llama GGUFs)
  const baseUrl = ollamaEndpoint.replace(/\/+$/, "");
  const modelName =
    model.hfRepo
      ? `hf.co/${model.hfRepo}`
      : ollamaModelName || model.name;
  const combinedSystem = buildCombinedSystemPrompt(
    systemPrompt,
    attachedFiles,
    enabledPlugins
  );

  const resp = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model: modelName,
      stream: true,
      messages: [
        ...(combinedSystem ? [{ role: "system", content: combinedSystem }] : []),
        ...messages.slice(-18).map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
  });

  if (!resp.ok) {
    throw new Error(
      `Local endpoint ${baseUrl} returned HTTP ${resp.status}. Ensure Ollama/LM Studio is running with CORS enabled and model "${modelName}" pulled.`
    );
  }

  const reader = resp.body?.getReader();
  if (!reader) throw new Error("No stream returned from local inference server.");
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === "[DONE]") return;
      try {
        const parsed = JSON.parse(dataStr) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const text = parsed.choices?.[0]?.delta?.content;
        if (text) onDelta(text);
      } catch {
        // skip partial JSON line
      }
    }
  }
}

export async function probeLocalEndpoint(
  endpoint: string
): Promise<{ reachable: boolean; models: string[]; error?: string }> {
  const clean = endpoint.replace(/\/+$/, "");
  try {
    const resp = await fetch(`${clean}/v1/models`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) {
      return {
        reachable: false,
        models: [],
        error: `HTTP ${resp.status} from ${clean}/v1/models`,
      };
    }
    const json = (await resp.json()) as { data?: Array<{ id?: string }> };
    const models = (json.data ?? []).map((m) => String(m.id ?? "")).filter(Boolean);
    return { reachable: true, models };
  } catch (err) {
    return {
      reachable: false,
      models: [],
      error:
        err instanceof Error
          ? err.message
          : `Could not reach ${clean}. Check that Ollama/LM Studio is running locally.`,
    };
  }
}

export interface PaperTradeSuggestion {
  action: "buy" | "sell" | "hold";
  symbol: string;
  shares: number;
}

export async function requestPaperTradeSuggestion(options: {
  model: ModelEntry;
  ollamaEndpoint: string;
  ollamaModelName: string;
  symbols: string[];
  quotes: Record<string, MarketQuote>;
  portfolio: PaperPortfolio;
  maxOrderUsd: number;
  signal: AbortSignal;
}): Promise<PaperTradeSuggestion> {
  const { model, ollamaEndpoint, ollamaModelName, symbols, quotes, portfolio } = options;
  if (model.backend !== "ollama" || model.family !== "Qwen") {
    throw new Error("Paper automation requires a local Ollama Qwen model.");
  }
  const baseUrl = ollamaEndpoint.replace(/\/+$/, "");
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl);
  } catch {
    throw new Error("Configure a valid local Ollama endpoint before enabling automation.");
  }
  if (
    endpoint.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)
  ) {
    throw new Error("Automated paper trading only connects to an Ollama service on this machine.");
  }
  if (symbols.length === 0 || symbols.some((symbol) => !isStockSymbol(symbol))) {
    throw new Error("Paper automation requires a non-empty stock allowlist.");
  }

  const modelName = model.hfRepo ? `hf.co/${model.hfRepo}` : ollamaModelName || model.name;
  const request = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: options.signal,
    body: JSON.stringify({
      model: modelName,
      stream: false,
      format: "json",
      temperature: 0.1,
      messages: [
        {
          role: "system",
          content:
            "You generate exactly one paper-trading suggestion for stocks. Return only JSON with exactly these fields: action (buy, sell, or hold), symbol (one allowlisted ticker), shares (a finite positive number for buy/sell, 0 for hold). Never request a live broker order. If data is insufficient, choose hold. Buy only symbols with no current position; sell only symbols currently held. Keep the requested order's notional at or below the supplied order limit.",
        },
        {
          role: "user",
          content: JSON.stringify({
            allowlist: symbols,
            maxOrderUsd: options.maxOrderUsd,
            quotes: symbols.map((symbol) => quotes[symbol]).filter(Boolean),
            paperPortfolio: {
              cash: portfolio.cash,
              positions: portfolio.positions.filter((position) =>
                symbols.includes(position.symbol)
              ),
            },
          }),
        },
      ],
    }),
  });
  if (!request.ok) {
    throw new Error(
      `Local Qwen endpoint returned HTTP ${request.status}; verify Ollama is running with model "${modelName}".`
    );
  }

  const response = (await request.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = response.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new Error("Local Qwen returned no paper-trade suggestion.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("Local Qwen returned malformed JSON; no paper order was made.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Local Qwen returned an invalid suggestion; no paper order was made.");
  }
  const suggestion = parsed as Record<string, unknown>;
  const action = suggestion.action;
  const symbol =
    typeof suggestion.symbol === "string"
      ? suggestion.symbol.trim().toUpperCase()
      : "";
  const shares = Number(suggestion.shares);
  if (
    (action !== "buy" && action !== "sell" && action !== "hold") ||
    !symbols.includes(symbol) ||
    (action !== "hold" && (!Number.isFinite(shares) || shares <= 0))
  ) {
    throw new Error("Local Qwen returned an out-of-policy suggestion; no paper order was made.");
  }
  return { action, symbol, shares: action === "hold" ? 0 : shares };
}
