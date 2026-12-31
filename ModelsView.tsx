import { useEffect, useState } from "react";
import {
  Check,
  Cpu,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from "lucide-react";
import type { ModelEntry, WebGPUInfo } from "../types/suite";
import { detectWebGPU } from "../lib/models";
import {
  getLoadedWebLLMModelId,
  loadWebLLMModel,
  probeLocalEndpoint,
  unloadWebLLMModel,
} from "../lib/inference";

interface ModelsViewProps {
  models: ModelEntry[];
  activeModelId: string;
  ollamaEndpoint: string;
  ollamaModelName: string;
  onSelectModel: (id: string) => void;
  onAddCustomModel: (model: ModelEntry) => void;
  onRemoveCustomModel: (id: string) => void;
  onUpdateOllamaConfig: (endpoint: string, modelName: string) => void;
}

interface HfSearchResult {
  id: string;
  author: string;
  downloads: number;
  likes: number;
  pipeline_tag: string;
  tags: string[];
  lastModified: string;
  gated: boolean;
}

export function ModelsView({
  models,
  activeModelId,
  ollamaEndpoint,
  ollamaModelName,
  onSelectModel,
  onAddCustomModel,
  onRemoveCustomModel,
  onUpdateOllamaConfig,
}: ModelsViewProps) {
  const [filter, setFilter] = useState<
    "all" | "abliterated" | "llama" | "webgpu" | "cloud"
  >("all");
  const [gpuInfo, setGpuInfo] = useState<WebGPUInfo | null>(null);
  const [loadedWebGPU, setLoadedWebGPU] = useState<string | null>(
    getLoadedWebLLMModelId()
  );
  const [loadState, setLoadState] = useState<{
    modelId: string;
    text: string;
    progress: number;
    error?: string;
  } | null>(null);

  // HuggingFace search state
  const [hfQuery, setHfQuery] = useState("abliterated qwen");
  const [hfResults, setHfResults] = useState<HfSearchResult[]>([]);
  const [hfLoading, setHfLoading] = useState(false);
  const [hfError, setHfError] = useState<string | null>(null);

  // Ollama probe state
  const [endpointDraft, setEndpointDraft] = useState(ollamaEndpoint);
  const [modelDraft, setModelDraft] = useState(ollamaModelName);
  const [probeState, setProbeState] = useState<{
    checking: boolean;
    reachable?: boolean;
    models?: string[];
    error?: string;
  }>({ checking: false });

  useEffect(() => {
    detectWebGPU().then(setGpuInfo);
  }, []);

  const filteredModels = models.filter((m) => {
    if (filter === "abliterated") return Boolean(m.abliterated);
    if (filter === "llama") return m.family === "Llama";
    if (filter === "webgpu") return m.backend === "webgpu";
    if (filter === "cloud") return m.backend === "cloud";
    return true;
  });

  const handleLoadWebGPU = async (model: ModelEntry) => {
    const target = model.webllmId || model.id.replace(/^webgpu:/, "");
    setLoadState({ modelId: model.id, text: "Preparing WebGPU...", progress: 0.05 });
    try {
      await loadWebLLMModel(target, (text, progress) => {
        setLoadState({ modelId: model.id, text, progress });
      });
      setLoadedWebGPU(target);
      onSelectModel(model.id);
    } catch (err) {
      setLoadState({
        modelId: model.id,
        text: "WebGPU load failed",
        progress: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleUnloadWebGPU = async () => {
    await unloadWebLLMModel();
    setLoadedWebGPU(null);
    setLoadState(null);
  };

  const handleSearchHF = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!hfQuery.trim()) return;
    setHfLoading(true);
    setHfError(null);
    try {
      const resp = await fetch(
        `/api/hf/search?q=${encodeURIComponent(hfQuery.trim())}&limit=10`
      );
      const data = (await resp.json()) as {
        results?: HfSearchResult[];
        error?: string;
      };
      if (!resp.ok || data.error) {
        throw new Error(data.error || "HuggingFace search failed.");
      }
      setHfResults(data.results ?? []);
    } catch (err) {
      setHfError(err instanceof Error ? err.message : "Failed to search HuggingFace.");
    } finally {
      setHfLoading(false);
    }
  };

  const handleAddFromHF = (item: HfSearchResult) => {
    const isQwen = item.id.toLowerCase().includes("qwen");
    const isLlama = item.id.toLowerCase().includes("llama");
    const isAbli =
      item.id.toLowerCase().includes("abliterated") ||
      item.id.toLowerCase().includes("obliterated") ||
      item.id.toLowerCase().includes("uncensored");

    const newModel: ModelEntry = {
      id: `hf:${item.id}`,
      name: item.id.split("/").pop() || item.id,
      family: isQwen ? "Qwen" : isLlama ? "Llama" : "Custom",
      backend: "ollama",
      hfRepo: item.id,
      quant: item.tags.some((t) => t.toLowerCase().includes("gguf"))
        ? "GGUF"
        : "HF Repo",
      params: "HF",
      contextLength: "32K",
      vramGb: 5.5,
      abliterated: isAbli,
      description: `Added from HuggingFace (${item.id}). Pull locally via Ollama using \`ollama run hf.co/${item.id}\`.`,
      tags: item.tags.slice(0, 4),
    };
    onAddCustomModel(newModel);
    onSelectModel(newModel.id);
  };

  const handleProbeOllama = async () => {
    onUpdateOllamaConfig(endpointDraft, modelDraft);
    setProbeState({ checking: true });
    const res = await probeLocalEndpoint(endpointDraft);
    setProbeState({
      checking: false,
      reachable: res.reachable,
      models: res.models,
      error: res.error,
    });
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Hardware & Local Server Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#F3F6FA]">
                  Browser WebGPU Hardware
                </h2>
                <p className="mt-1 text-xs text-[#98A2B3]">
                  Direct offline inference runs Llama & Qwen MLC weights inside your
                  local GPU via WebLLM.
                </p>
              </div>
              <Cpu className="h-4 w-4 shrink-0 text-[#667085]" />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.08] pt-4 text-xs">
              <div>
                <div className="text-[#667085]">Status</div>
                <div
                  className={`mt-0.5 font-medium ${
                    gpuInfo?.supported ? "text-emerald-400" : "text-amber-300"
                  }`}
                >
                  {gpuInfo ? (gpuInfo.supported ? "Supported" : "Unavailable") : "Checking..."}
                </div>
              </div>
              <div>
                <div className="text-[#667085]">Adapter</div>
                <div className="mt-0.5 truncate font-mono text-[#E6E9EF]">
                  {gpuInfo?.adapterName ?? "—"}
                </div>
              </div>
              <div>
                <div className="text-[#667085]">Max Buffer</div>
                <div className="mt-0.5 font-mono tabular-nums text-[#E6E9EF]">
                  {gpuInfo?.maxBufferMb ? `${gpuInfo.maxBufferMb} MB` : "—"}
                </div>
              </div>
              <div>
                <div className="text-[#667085]">Loaded Model</div>
                <div className="mt-0.5 truncate font-mono text-[#E6E9EF]">
                  {loadedWebGPU ?? "None"}
                </div>
              </div>
            </div>

            {gpuInfo?.error && (
              <p className="mt-3 text-xs text-amber-300/90">{gpuInfo.error}</p>
            )}
            {loadedWebGPU && (
              <button
                type="button"
                onClick={handleUnloadWebGPU}
                className="mt-3 rounded-md border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-[#CBD2DF] hover:bg-white/[0.05] cursor-pointer"
              >
                Unload WebGPU Memory
              </button>
            )}
          </div>

          <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#F3F6FA]">
                  Local Ollama / llama.cpp Server
                </h2>
                <p className="mt-1 text-xs text-[#98A2B3]">
                  Connect directly to an OpenAI-compatible local server hosting
                  HuggingFace abliterated Qwen & Llama GGUF checkpoints.
                </p>
              </div>
              <Server className="h-4 w-4 shrink-0 text-[#667085]" />
            </div>

            <div className="mt-4 space-y-2.5">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={endpointDraft}
                  onChange={(e) => setEndpointDraft(e.target.value)}
                  placeholder="http://127.0.0.1:11434"
                  className="flex-1 rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-1.5 font-mono text-xs text-[#E6E9EF] outline-none focus:border-emerald-500/60"
                />
                <button
                  type="button"
                  onClick={handleProbeOllama}
                  disabled={probeState.checking}
                  className="flex items-center justify-center gap-1.5 rounded-md bg-[#1D222D] px-3.5 py-1.5 text-xs font-medium text-[#E6E9EF] hover:bg-[#252C3A] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {probeState.checking ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>Test & Save</span>
                </button>
              </div>
              <input
                type="text"
                value={modelDraft}
                onChange={(e) => setModelDraft(e.target.value)}
                placeholder="Default model tag (e.g. hf.co/mlabonne/Qwen2.5-7B-Instruct-abliterated)"
                className="w-full rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-1.5 font-mono text-xs text-[#CBD2DF] outline-none focus:border-emerald-500/60"
              />
              {probeState.reachable === true && (
                <div className="text-xs text-emerald-400">
                  Connected. Detected {probeState.models?.length ?? 0} local model(s).
                </div>
              )}
              {probeState.reachable === false && (
                <div className="text-xs text-amber-300">
                  {probeState.error || "Endpoint unreachable."}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Model Catalog */}
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#F3F6FA]">
                Model Registry
              </h2>
              <p className="text-xs text-[#98A2B3]">
                Cloud, WebGPU-native, and HuggingFace abliterated Qwen & Llama models.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#11141B] p-1">
              {(
                [
                  ["all", "All"],
                  ["abliterated", "Abliterated Qwen & Llama"],
                  ["llama", "Llama"],
                  ["webgpu", "WebGPU Offline"],
                  ["cloud", "Cloud"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filter === key
                      ? "bg-[#1D2330] text-[#F3F6FA]"
                      : "text-[#98A2B3] hover:text-[#E6E9EF]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredModels.map((model) => {
              const isActive = model.id === activeModelId;
              const isLoaded =
                model.backend === "webgpu" &&
                loadedWebGPU === (model.webllmId || model.id.replace(/^webgpu:/, ""));
              const isCustom = model.id.startsWith("hf:") && !models.slice(0, 13).some((b) => b.id === model.id);
              const thisLoad = loadState?.modelId === model.id ? loadState : null;

              return (
                <div
                  key={model.id}
                  className={`flex flex-col justify-between rounded-lg border p-4 transition-colors ${
                    isActive
                      ? "border-emerald-500/45 bg-[#131820]"
                      : "border-white/[0.08] bg-[#11141B] hover:border-white/[0.14]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#667085]">
                          {model.family} · {model.backend.toUpperCase()} ·{" "}
                          {model.params}
                          {model.abliterated ? " · Abliterated" : ""}
                        </div>
                        <h3 className="mt-0.5 truncate text-sm font-semibold text-[#F3F6FA]">
                          {model.name}
                        </h3>
                      </div>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => onRemoveCustomModel(model.id)}
                          aria-label="Remove custom model"
                          className="rounded p-1 text-[#667085] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#98A2B3]">
                      {model.description}
                    </p>
                    {model.hfRepo && (
                      <div className="mt-2 flex items-center gap-2 font-mono text-[11px] text-[#667085]">
                        <span className="truncate">{model.hfRepo}</span>
                        <a
                          href={`https://huggingface.co/${model.hfRepo}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 text-emerald-400 hover:text-emerald-300"
                          aria-label="Open on HuggingFace"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                  </div>

                  {thisLoad && (
                    <div className="mt-3 rounded bg-[#0B0D11] p-2.5 text-[11px]">
                      <div className="flex justify-between text-[#98A2B3]">
                        <span className="truncate">{thisLoad.text}</span>
                        <span className="ml-2 font-mono tabular-nums">
                          {Math.round(thisLoad.progress * 100)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className={`h-full transition-all ${
                            thisLoad.error ? "bg-red-500" : "bg-emerald-500"
                          }`}
                          style={{ width: `${Math.max(4, thisLoad.progress * 100)}%` }}
                        />
                      </div>
                      {thisLoad.error && (
                        <p className="mt-1.5 text-red-400">{thisLoad.error}</p>
                      )}
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                    <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                      {model.vramGb > 0 ? `~${model.vramGb} GB VRAM` : "No local VRAM"}{" "}
                      · {model.contextLength} ctx
                    </span>
                    <div className="flex items-center gap-2">
                      {model.backend === "webgpu" && (
                        <button
                          type="button"
                          onClick={() => handleLoadWebGPU(model)}
                          disabled={Boolean(thisLoad && !thisLoad.error && thisLoad.progress < 1)}
                          className="flex items-center gap-1 rounded-md border border-white/[0.1] px-2.5 py-1.5 text-xs font-medium text-[#E6E9EF] hover:bg-white/[0.06] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          <span>{isLoaded ? "Loaded" : "Load in WebGPU"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectModel(model.id)}
                        className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-[#1B212C] text-[#E6E9EF] hover:bg-[#242C3B]"
                        }`}
                      >
                        {isActive && <Check className="h-3 w-3" />}
                        <span>{isActive ? "Active" : "Use"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Live HuggingFace Hub Discovery */}
        <section className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#F3F6FA]">
                HuggingFace Hub Explorer
              </h2>
              <p className="text-xs text-[#98A2B3]">
                Search live repositories for abliterated/obliterated Qwen, Llama, or
                GGUF checkpoints and add them directly to your local registry.
              </p>
            </div>
            <form onSubmit={handleSearchHF} className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
                <input
                  type="text"
                  value={hfQuery}
                  onChange={(e) => setHfQuery(e.target.value)}
                  placeholder="abliterated qwen"
                  className="w-56 rounded-md border border-white/[0.1] bg-[#0B0D11] py-1.5 pl-8 pr-3 text-xs text-[#E6E9EF] outline-none focus:border-emerald-500/60"
                />
              </div>
              <button
                type="submit"
                disabled={hfLoading}
                className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-[#062118] hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {hfLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>Search Hub</span>
              </button>
            </form>
          </div>

          {hfError && (
            <p className="mt-4 text-xs text-red-400">{hfError}</p>
          )}

          {hfResults.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#667085]">
                    <th className="py-2 pr-4 font-medium">Repository</th>
                    <th className="py-2 pr-4 font-medium">Pipeline</th>
                    <th className="py-2 pr-4 text-right font-medium">Downloads</th>
                    <th className="py-2 pr-4 text-right font-medium">Likes</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {hfResults.map((item) => {
                    const alreadyAdded = models.some(
                      (m) => m.hfRepo?.toLowerCase() === item.id.toLowerCase()
                    );
                    return (
                      <tr key={item.id} className="hover:bg-white/[0.025]">
                        <td className="py-2.5 pr-4 font-mono text-[#E6E9EF]">
                          <a
                            href={`https://huggingface.co/${item.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-emerald-300 hover:underline"
                          >
                            {item.id}
                          </a>
                        </td>
                        <td className="py-2.5 pr-4 text-[#98A2B3]">
                          {item.pipeline_tag}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#CBD2DF]">
                          {item.downloads.toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#CBD2DF]">
                          {item.likes.toLocaleString()}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => handleAddFromHF(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] px-2.5 py-1 text-xs font-medium text-[#E6E9EF] hover:bg-white/[0.06] disabled:text-emerald-400 disabled:border-emerald-500/30 whitespace-nowrap cursor-pointer"
                          >
                            {alreadyAdded ? (
                              <>
                                <Check className="h-3 w-3" />
                                <span>Added</span>
                              </>
                            ) : (
                              <>
                                <Plus className="h-3 w-3" />
                                <span>Add</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!hfLoading && !hfError && hfResults.length === 0 && (
            <p className="mt-4 text-xs text-[#667085]">
              Run a query such as &ldquo;abliterated qwen&rdquo;, &ldquo;llama 3.1
              uncensored&rdquo;, or &ldquo;qwen2.5 coder gguf&rdquo; to fetch live
              HuggingFace Hub results.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
