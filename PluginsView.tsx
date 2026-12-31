import { useRef, useState } from "react";
import { Download, Loader2, Play, Plus, Trash2, Upload } from "lucide-react";
import type {
  MarketQuote,
  PaperPortfolio,
  PluginDefinition,
  WorkspaceFile,
} from "../types/suite";
import { executePlugin } from "../lib/pluginRunner";

interface PluginsViewProps {
  plugins: PluginDefinition[];
  files: WorkspaceFile[];
  portfolio: PaperPortfolio;
  quotes: Record<string, MarketQuote>;
  onSavePlugin: (plugin: PluginDefinition) => void;
  onCreatePlugin: () => PluginDefinition;
  onDeletePlugin: (id: string) => void;
  onImportPlugin: (plugin: PluginDefinition) => void;
}

export function PluginsView({
  plugins,
  files,
  portfolio,
  quotes,
  onSavePlugin,
  onCreatePlugin,
  onDeletePlugin,
  onImportPlugin,
}: PluginsViewProps) {
  const [selectedId, setSelectedId] = useState(plugins[0]?.id ?? "");
  const [paramDraft, setParamDraft] = useState("{}");
  const [runResult, setRunResult] = useState<{
    ok: boolean;
    output: unknown;
    durationMs: number;
    error?: string;
  } | null>(null);
  const [running, setRunning] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

  const selected = plugins.find((p) => p.id === selectedId) ?? plugins[0] ?? null;

  const selectPlugin = (p: PluginDefinition) => {
    setSelectedId(p.id);
    const defaults: Record<string, unknown> = {};
    for (const [key, spec] of Object.entries(p.parametersSchema ?? {})) {
      defaults[key] = spec.default ?? "";
    }
    setParamDraft(JSON.stringify(defaults, null, 2));
    setRunResult(null);
  };

  const handleRun = async () => {
    if (!selected || running) return;
    let parsedParams: Record<string, unknown> = {};
    try {
      parsedParams = JSON.parse(paramDraft || "{}") as Record<string, unknown>;
    } catch {
      setRunResult({
        ok: false,
        output: null,
        durationMs: 0,
        error: "Parameters JSON is invalid.",
      });
      return;
    }

    setRunning(true);
    try {
      const res = await executePlugin(selected, parsedParams, {
        files,
        portfolio,
        quotesCache: quotes,
      });
      setRunResult(res);
    } finally {
      setRunning(false);
    }
  };

  const handleExport = (p: PluginDefinition) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${p.name}.plugin.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<PluginDefinition>;
      if (!parsed.name || !parsed.handlerCode) return;
      onImportPlugin({
        id: `plugin-${Date.now()}`,
        name: String(parsed.name),
        version: String(parsed.version || "1.0.0"),
        category: parsed.category || "Custom",
        description: String(parsed.description || "Imported custom tool plugin."),
        enabled: true,
        builtIn: false,
        parametersSchema: parsed.parametersSchema ?? {},
        handlerCode: String(parsed.handlerCode),
      });
    } catch {
      // ignore invalid JSON import
    }
  };

  return (
    <div className="flex h-full min-h-0">
      {/* Left Plugin List */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-white/[0.08] bg-[#0F1218]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <span className="text-xs font-medium text-[#98A2B3]">
            Modular Tool Plugins
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              title="Import plugin JSON"
              className="rounded p-1.5 text-[#98A2B3] hover:bg-white/[0.06] hover:text-[#E6E9EF] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const created = onCreatePlugin();
                selectPlugin(created);
              }}
              title="New custom plugin"
              className="rounded p-1.5 text-[#98A2B3] hover:bg-white/[0.06] hover:text-[#E6E9EF] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            ref={importRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              handleImportFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {plugins.map((p) => {
            const active = selected?.id === p.id;
            return (
              <div
                key={p.id}
                onClick={() => selectPlugin(p)}
                className={`flex items-center justify-between gap-2 rounded-md px-3 py-2.5 transition-colors cursor-pointer ${
                  active
                    ? "bg-[#1A202C] text-[#F3F6FA]"
                    : "text-[#98A2B3] hover:bg-white/[0.04] hover:text-[#E6E9EF]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs font-medium">
                    {p.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#667085]">
                    {p.category} · {p.enabled ? "Enabled" : "Disabled"}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={p.enabled}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => onSavePlugin({ ...p, enabled: !p.enabled })}
                  aria-label={`Toggle ${p.name}`}
                  className="h-4 w-4 accent-emerald-500 cursor-pointer"
                />
              </div>
            );
          })}
        </div>
      </aside>

      {/* Editor & Test Runner */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-[#0B0D11] p-6">
        {selected ? (
          <div className="mx-auto w-full max-w-4xl space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs text-[#667085]">
                  {selected.category} · v{selected.version}
                  {selected.builtIn ? " · Built-in" : " · Custom"}
                </div>
                <h2 className="mt-0.5 font-mono text-lg font-semibold text-[#F3F6FA]">
                  {selected.name}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExport(selected)}
                  className="flex items-center gap-1.5 rounded-md border border-white/[0.1] px-2.5 py-1.5 text-xs text-[#CBD2DF] hover:bg-white/[0.05] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export JSON</span>
                </button>
                {!selected.builtIn && (
                  <button
                    type="button"
                    onClick={() => onDeletePlugin(selected.id)}
                    className="rounded-md border border-white/[0.1] p-1.5 text-[#98A2B3] hover:border-red-500/40 hover:text-red-400 cursor-pointer"
                    title="Delete custom plugin"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#98A2B3]">
                  Tool Name
                </label>
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) =>
                    onSavePlugin({ ...selected, name: e.target.value })
                  }
                  className="w-full rounded-md border border-white/[0.1] bg-[#11141B] px-3 py-2 font-mono text-xs text-[#F3F6FA] outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#98A2B3]">
                  Description
                </label>
                <input
                  type="text"
                  value={selected.description}
                  onChange={(e) =>
                    onSavePlugin({ ...selected, description: e.target.value })
                  }
                  className="w-full rounded-md border border-white/[0.1] bg-[#11141B] px-3 py-2 text-xs text-[#F3F6FA] outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-[#98A2B3]">
                <span>JavaScript Handler Body</span>
                <span className="font-mono text-[11px] text-[#667085]">
                  Available: params, ctx.fetchQuote, ctx.listFiles, ctx.readFile, ctx.getPortfolio, ctx.sha256
                </span>
              </div>
              <textarea
                value={selected.handlerCode}
                onChange={(e) =>
                  onSavePlugin({ ...selected, handlerCode: e.target.value })
                }
                spellCheck={false}
                className="h-56 w-full resize-y rounded-lg border border-white/[0.1] bg-[#0D1016] p-4 font-mono text-[13px] leading-relaxed text-[#E6E9EF] outline-none focus:border-emerald-500/60"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-[#E6E9EF]">
                    Test Parameters (JSON)
                  </span>
                  <button
                    type="button"
                    onClick={handleRun}
                    disabled={running}
                    className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1 text-xs font-semibold text-[#062118] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                  >
                    {running ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                    <span>Test Run</span>
                  </button>
                </div>
                <textarea
                  value={paramDraft}
                  onChange={(e) => setParamDraft(e.target.value)}
                  spellCheck={false}
                  className="h-36 w-full resize-none rounded-md border border-white/[0.08] bg-[#0B0D11] p-3 font-mono text-xs text-[#E6E9EF] outline-none"
                />
              </div>

              <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-[#E6E9EF]">Output</span>
                  {runResult && (
                    <span className="font-mono text-[11px] tabular-nums text-[#667085]">
                      {runResult.durationMs} ms
                    </span>
                  )}
                </div>
                <pre className="h-36 overflow-auto rounded-md border border-white/[0.08] bg-[#0B0D11] p-3 font-mono text-xs whitespace-pre-wrap text-emerald-300">
                  {!runResult
                    ? "Run the plugin to inspect its JSON result."
                    : runResult.ok
                      ? JSON.stringify(runResult.output, null, 2)
                      : `Error: ${runResult.error}`}
                </pre>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-[#667085]">
            Select or create a plugin to configure it.
          </div>
        )}
      </div>
    </div>
  );
}
