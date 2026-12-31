import type {
  MarketQuote,
  PaperPortfolio,
  PluginDefinition,
  WorkspaceFile,
} from "../types/suite";
import { sha256Hex } from "./crypto";

export interface PluginContext {
  fetchQuote: (symbol: string) => Promise<MarketQuote>;
  listFiles: () => WorkspaceFile[];
  readFile: (name: string) => WorkspaceFile | undefined;
  getPortfolio: () => PaperPortfolio;
  sha256: (text: string) => Promise<string>;
}

export async function executePlugin(
  plugin: PluginDefinition,
  params: Record<string, unknown>,
  deps: {
    files: WorkspaceFile[];
    portfolio: PaperPortfolio;
    quotesCache: Record<string, MarketQuote>;
  }
): Promise<{ ok: boolean; output: unknown; durationMs: number; error?: string }> {
  const started = performance.now();

  const ctx: PluginContext = {
    fetchQuote: async (symbol: string) => {
      const sym = symbol.trim().toUpperCase();
      const resp = await fetch(
        `/api/market/quote?symbol=${encodeURIComponent(sym)}`
      );
      if (!resp.ok) {
        const cached = deps.quotesCache[sym];
        if (cached) return cached;
        throw new Error(`Quote feed unavailable for ${sym} (HTTP ${resp.status}).`);
      }
      return (await resp.json()) as MarketQuote;
    },
    listFiles: () => deps.files,
    readFile: (name: string) =>
      deps.files.find((f) => f.name.toLowerCase() === name.toLowerCase()),
    getPortfolio: () => deps.portfolio,
    sha256: sha256Hex,
  };

  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {})
      .constructor as new (
      ...args: string[]
    ) => (p: Record<string, unknown>, c: PluginContext) => Promise<unknown>;

    const fn = new AsyncFunction("params", "ctx", plugin.handlerCode);

    const output = await Promise.race([
      fn(params, ctx),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Plugin execution timed out (10s).")), 10_000)
      ),
    ]);

    return {
      ok: true,
      output,
      durationMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    return {
      ok: false,
      output: null,
      durationMs: Math.round(performance.now() - started),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
