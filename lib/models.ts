import type { ModelEntry, WebGPUInfo } from "../types/suite";

export const BUILT_IN_MODELS: ModelEntry[] = [
  {
    id: "ollama:huihui-qwen3.5-4b-abliterated",
    name: "Huihui Qwen3.5 4B Abliterated (Q4_K_M GGUF)",
    family: "Qwen",
    backend: "ollama",
    quant: "Q4_K_M GGUF",
    params: "4B",
    contextLength: "32K",
    vramGb: 3.2,
    abliterated: true,
    description:
      "Local Huihui Qwen3.5 4B GGUF served by Ollama. Import the Q4_K_M file into Ollama as huihui-qwen3.5-4b-abliterated.",
    tags: ["abliterated", "qwen", "local", "gguf", "default"],
  },
  {
    id: "cloud:gemini-helium",
    name: "Gemini Helium (Cloud)",
    family: "Gemini",
    backend: "cloud",
    params: "Cloud",
    contextLength: "1M",
    vramGb: 0,
    description:
      "Fast server-routed cloud reasoning model with streaming Markdown output and workspace file context support.",
    tags: ["cloud", "streaming", "default"],
  },
  {
    id: "cloud:gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash Lite (Cloud)",
    family: "Gemini",
    backend: "cloud",
    params: "Cloud",
    contextLength: "1M",
    vramGb: 0,
    description:
      "Low-latency cloud model ideal for rapid file summarization, ticker triage, and quick code checks.",
    tags: ["cloud", "fast"],
  },
  {
    id: "hf:mlabonne/Qwen2.5-7B-Instruct-abliterated",
    name: "Qwen2.5 7B Instruct Abliterated",
    family: "Qwen",
    backend: "ollama",
    hfRepo: "mlabonne/Qwen2.5-7B-Instruct-abliterated",
    quant: "Q4_K_M GGUF",
    params: "7.6B",
    contextLength: "32K",
    vramGb: 5.2,
    abliterated: true,
    description:
      "Refusal-abliterated Qwen2.5 7B tuned for unrestricted research, red-teaming, and quantitative drafting. Run locally via Ollama or llama.cpp.",
    tags: ["abliterated", "qwen", "huggingface", "gguf"],
  },
  {
    id: "hf:mlabonne/Qwen2.5-3B-Instruct-abliterated",
    name: "Qwen2.5 3B Instruct Abliterated",
    family: "Qwen",
    backend: "ollama",
    hfRepo: "mlabonne/Qwen2.5-3B-Instruct-abliterated",
    quant: "Q4_K_M GGUF",
    params: "3.1B",
    contextLength: "32K",
    vramGb: 2.3,
    abliterated: true,
    description:
      "Compact abliterated Qwen2.5 model suited for laptops and edge GPUs via Ollama or LM Studio.",
    tags: ["abliterated", "qwen", "lightweight"],
  },
  {
    id: "hf:huihui-ai/Qwen2.5-14B-Instruct-abliterated-v2",
    name: "Qwen2.5 14B Instruct Abliterated v2",
    family: "Qwen",
    backend: "ollama",
    hfRepo: "huihui-ai/Qwen2.5-14B-Instruct-abliterated-v2",
    quant: "Q4_K_M GGUF",
    params: "14.7B",
    contextLength: "32K",
    vramGb: 9.8,
    abliterated: true,
    description:
      "High-capability abliterated Qwen model with strong multi-step Python coding and financial analysis accuracy.",
    tags: ["abliterated", "qwen", "reasoning"],
  },
  {
    id: "hf:huihui-ai/Qwen2.5-Coder-7B-Instruct-abliterated",
    name: "Qwen2.5 Coder 7B Abliterated",
    family: "Qwen",
    backend: "ollama",
    hfRepo: "huihui-ai/Qwen2.5-Coder-7B-Instruct-abliterated",
    quant: "Q4_K_M GGUF",
    params: "7.6B",
    contextLength: "32K",
    vramGb: 5.4,
    abliterated: true,
    description:
      "Code-focused abliterated Qwen model optimized for Python quant notebooks, API connectors, and plugin authoring.",
    tags: ["abliterated", "qwen", "coding"],
  },
  {
    id: "hf:mlabonne/Meta-Llama-3.1-8B-Instruct-abliterated",
    name: "Llama 3.1 8B Instruct Abliterated",
    family: "Llama",
    backend: "ollama",
    hfRepo: "mlabonne/Meta-Llama-3.1-8B-Instruct-abliterated",
    quant: "Q4_K_M GGUF",
    params: "8.0B",
    contextLength: "128K",
    vramGb: 5.6,
    abliterated: true,
    description:
      "Abliterated Meta Llama 3.1 8B with long 128K context for summarizing local workspace documents offline.",
    tags: ["abliterated", "llama", "huggingface"],
  },
  {
    id: "hf:huihui-ai/Llama-3.1-8B-Lexi-Uncensored-V2",
    name: "Llama 3.1 8B Lexi Uncensored V2",
    family: "Llama",
    backend: "ollama",
    hfRepo: "huihui-ai/Llama-3.1-8B-Lexi-Uncensored-V2",
    quant: "Q4_K_M GGUF",
    params: "8.0B",
    contextLength: "128K",
    vramGb: 5.6,
    abliterated: true,
    description:
      "Direct-response Llama 3.1 variant hosted on HuggingFace for local unfiltered workflows.",
    tags: ["uncensored", "llama", "gguf"],
  },
  {
    id: "webgpu:Llama-3.2-1B-Instruct-q4f16_1-MLC",
    name: "Llama 3.2 1B (WebGPU)",
    family: "Llama",
    backend: "webgpu",
    webllmId: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    quant: "q4f16_1 MLC",
    params: "1.2B",
    contextLength: "128K",
    vramGb: 0.9,
    description:
      "Runs directly inside your browser GPU via WebLLM with zero backend calls once cached in IndexedDB/CacheStorage.",
    tags: ["webgpu", "offline", "llama"],
  },
  {
    id: "webgpu:Llama-3.2-3B-Instruct-q4f16_1-MLC",
    name: "Llama 3.2 3B (WebGPU)",
    family: "Llama",
    backend: "webgpu",
    webllmId: "Llama-3.2-3B-Instruct-q4f16_1-MLC",
    quant: "q4f16_1 MLC",
    params: "3.2B",
    contextLength: "128K",
    vramGb: 2.2,
    description:
      "Balanced offline browser-native Llama 3.2 model accelerated by WebGPU shaders.",
    tags: ["webgpu", "offline", "llama"],
  },
  {
    id: "webgpu:Qwen2.5-3B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 3B Instruct (WebGPU)",
    family: "Qwen",
    backend: "webgpu",
    webllmId: "Qwen2.5-3B-Instruct-q4f16_1-MLC",
    quant: "q4f16_1 MLC",
    params: "3.1B",
    contextLength: "32K",
    vramGb: 2.5,
    description:
      "Offline browser-native Qwen2.5 3B model cached locally in WebGPU memory for private sessions.",
    tags: ["webgpu", "offline", "qwen"],
  },
  {
    id: "webgpu:Qwen2.5-7B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 7B Instruct (WebGPU)",
    family: "Qwen",
    backend: "webgpu",
    webllmId: "Qwen2.5-7B-Instruct-q4f16_1-MLC",
    quant: "q4f16_1 MLC",
    params: "7.6B",
    contextLength: "32K",
    vramGb: 5.1,
    description:
      "High-accuracy browser-native Qwen2.5 7B model for desktop GPUs with 6GB+ VRAM.",
    tags: ["webgpu", "offline", "qwen"],
  },
  {
    id: "webgpu:DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC",
    name: "DeepSeek R1 Qwen 7B (WebGPU)",
    family: "DeepSeek",
    backend: "webgpu",
    webllmId: "DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC",
    quant: "q4f16_1 MLC",
    params: "7.6B",
    contextLength: "32K",
    vramGb: 5.2,
    description:
      "Chain-of-thought reasoning distilled into Qwen 7B, compiled for direct WebGPU browser inference.",
    tags: ["webgpu", "reasoning", "qwen"],
  },
];

export async function detectWebGPU(): Promise<WebGPUInfo> {
  const nav = navigator as Navigator & {
    gpu?: {
      requestAdapter: () => Promise<{
        info?: { vendor?: string; architecture?: string; device?: string; description?: string };
        features?: Set<string>;
        limits?: { maxBufferSize?: number };
      } | null>;
    };
  };

  if (!nav.gpu) {
    return {
      supported: false,
      adapterName: "Unavailable",
      vendor: "None",
      maxBufferMb: 0,
      hasF16: false,
      error: "Browser does not expose navigator.gpu. Use Chrome/Edge/Arc or switch to Cloud or Ollama mode.",
    };
  }

  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) {
      return {
        supported: false,
        adapterName: "No GPU adapter",
        vendor: "None",
        maxBufferMb: 0,
        hasF16: false,
        error: "WebGPU API is present, but no hardware adapter was granted.",
      };
    }

    const info = adapter.info;
    const maxBufferMb = Math.round(
      ((adapter.limits?.maxBufferSize ?? 0) / (1024 * 1024))
    );
    const hasF16 = Boolean(adapter.features?.has("shader-f16"));

    return {
      supported: true,
      adapterName:
        info?.description || info?.device || info?.architecture || "WebGPU Adapter",
      vendor: info?.vendor || "GPU",
      maxBufferMb,
      hasF16,
    };
  } catch (err) {
    return {
      supported: false,
      adapterName: "Error",
      vendor: "None",
      maxBufferMb: 0,
      hasF16: false,
      error: err instanceof Error ? err.message : "Failed to initialize WebGPU.",
    };
  }
}
