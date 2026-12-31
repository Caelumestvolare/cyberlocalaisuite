import { useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import type { SystemPromptPreset } from "../types/suite";

interface PromptsViewProps {
  prompts: SystemPromptPreset[];
  activePromptId: string;
  onSavePrompt: (preset: SystemPromptPreset) => void;
  onCreatePrompt: () => SystemPromptPreset;
  onDeletePrompt: (id: string) => void;
  onApplyToChat: (id: string) => void;
}

export function PromptsView({
  prompts,
  activePromptId,
  onSavePrompt,
  onCreatePrompt,
  onDeletePrompt,
  onApplyToChat,
}: PromptsViewProps) {
  const [selectedId, setSelectedId] = useState(activePromptId || prompts[0]?.id || "");
  const selected = prompts.find((p) => p.id === selectedId) ?? prompts[0] ?? null;

  const estTokens = selected
    ? Math.max(1, Math.round(selected.content.length / 4))
    : 0;

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-72 shrink-0 flex-col border-r border-white/[0.08] bg-[#0F1218]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <span className="text-xs font-medium text-[#98A2B3]">
            System Prompt Library
          </span>
          <button
            type="button"
            onClick={() => {
              const created = onCreatePrompt();
              setSelectedId(created.id);
            }}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#E6E9EF] hover:bg-white/[0.06] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {prompts.map((p) => {
            const active = selected?.id === p.id;
            const inChat = p.id === activePromptId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className={`w-full rounded-md px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? "bg-[#1A202C] text-[#F3F6FA]"
                    : "text-[#98A2B3] hover:bg-white/[0.04] hover:text-[#E6E9EF]"
                }`}
              >
                <div className="truncate text-[13px] font-medium">{p.name}</div>
                <div className="mt-0.5 text-[11px] text-[#667085]">
                  {p.category}
                  {inChat ? " · Active in chat" : ""}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-[#0B0D11] p-6">
        {selected ? (
          <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#F3F6FA]">
                  Customize System Prompt
                </h2>
                <p className="text-xs text-[#98A2B3] tabular-nums">
                  Estimated ~{estTokens} tokens · Stored locally in your vault
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onApplyToChat(selected.id)}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected.id === activePromptId
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-emerald-500 text-[#062118] hover:bg-emerald-400"
                  }`}
                >
                  {selected.id === activePromptId && <Check className="h-3.5 w-3.5" />}
                  <span>
                    {selected.id === activePromptId
                      ? "Active in Chat"
                      : "Apply to Chat"}
                  </span>
                </button>
                {prompts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeletePrompt(selected.id)}
                    aria-label="Delete prompt"
                    className="rounded-md border border-white/[0.1] p-1.5 text-[#98A2B3] hover:border-red-500/40 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs text-[#98A2B3]">
                  Preset Name
                </label>
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) =>
                    onSavePrompt({
                      ...selected,
                      name: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-md border border-white/[0.1] bg-[#11141B] px-3 py-2 text-sm text-[#F3F6FA] outline-none focus:border-emerald-500/60"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-[#98A2B3]">
                  Category
                </label>
                <select
                  value={selected.category}
                  onChange={(e) =>
                    onSavePrompt({
                      ...selected,
                      category: e.target.value as SystemPromptPreset["category"],
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  className="w-full rounded-md border border-white/[0.1] bg-[#11141B] px-3 py-2 text-sm text-[#F3F6FA] outline-none focus:border-emerald-500/60"
                >
                  <option value="General">General</option>
                  <option value="Quant">Quant</option>
                  <option value="Coding">Coding</option>
                  <option value="Research">Research</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>
            </div>

            <div className="max-w-xs">
              <label className="mb-1.5 block text-xs text-[#98A2B3]">
                Cloud Reasoning Effort
              </label>
              <select
                value={selected.thinkingLevel ?? "medium"}
                onChange={(e) =>
                  onSavePrompt({
                    ...selected,
                    thinkingLevel: e.target.value as SystemPromptPreset["thinkingLevel"],
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="w-full rounded-md border border-white/[0.1] bg-[#11141B] px-3 py-2 text-sm text-[#F3F6FA] outline-none focus:border-emerald-500/60"
              >
                <option value="minimal">Minimal (Fastest)</option>
                <option value="low">Low</option>
                <option value="medium">Medium (Balanced)</option>
                <option value="high">High (Deep Analysis)</option>
              </select>
            </div>

            <div className="flex flex-1 flex-col">
              <label className="mb-1.5 block text-xs text-[#98A2B3]">
                System Instructions
              </label>
              <textarea
                value={selected.content}
                onChange={(e) =>
                  onSavePrompt({
                    ...selected,
                    content: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                placeholder="Write instructions that govern tone, formatting, safety/research posture, and tool usage..."
                className="min-h-[280px] flex-1 resize-none rounded-lg border border-white/[0.1] bg-[#11141B] p-4 font-mono text-[13px] leading-relaxed text-[#E6E9EF] outline-none focus:border-emerald-500/60"
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-[#667085]">
            Create a system prompt preset to begin.
          </div>
        )}
      </div>
    </div>
  );
}
