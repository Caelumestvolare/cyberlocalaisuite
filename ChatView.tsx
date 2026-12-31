import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Paperclip,
  Plus,
  Send,
  Square,
  Trash2,
  X,
  MessageSquare,
  AlertCircle,
  Sparkles,
  Wrench,
} from "lucide-react";
import type {
  Conversation,
  ModelEntry,
  PluginDefinition,
  PythonRunResult,
  SystemPromptPreset,
  WorkspaceFile,
} from "../types/suite";
import { MarkdownRenderer } from "./MarkdownRenderer";

interface ChatViewProps {
  conversations: Conversation[];
  activeConversation: Conversation | null;
  models: ModelEntry[];
  activeModel: ModelEntry;
  prompts: SystemPromptPreset[];
  files: WorkspaceFile[];
  plugins: PluginDefinition[];
  isStreaming: boolean;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onSelectModel: (modelId: string) => void;
  onSelectPrompt: (promptId: string) => void;
  onToggleAttachFile: (fileId: string) => void;
  onSendMessage: (text: string) => void;
  onStopStreaming: () => void;
  onRunPython: (code: string) => Promise<PythonRunResult>;
  onQuickRunPlugin: (pluginId: string) => void;
}

const STARTER_PROMPTS = [
  "Write a Python script to compute SMA(5), SMA(10), and RSI(14) from CIPHER_CONTEXT quotes.",
  "Compare abliterated Qwen2.5 7B vs Llama 3.1 8B for offline quantitative workflows.",
  "Design a risk-capped position sizing formula for a $100k Robinhood paper portfolio.",
  "Summarize my attached workspace files and flag any missing config fields.",
];

export function ChatView({
  conversations,
  activeConversation,
  models,
  activeModel,
  prompts,
  files,
  plugins,
  isStreaming,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onSelectModel,
  onSelectPrompt,
  onToggleAttachFile,
  onSendMessage,
  onStopStreaming,
  onRunPython,
  onQuickRunPlugin,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const [showFilePicker, setShowFilePicker] = useState(false);
  const [showToolBar, setShowToolBar] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeConversation?.messages.length, isStreaming]);

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    onSendMessage(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const attachedFiles = files.filter((f) =>
    activeConversation?.attachedFileIds.includes(f.id)
  );
  const activePrompt = prompts.find(
    (p) => p.id === activeConversation?.systemPromptId
  );
  const enabledPlugins = plugins.filter((p) => p.enabled);

  return (
    <div className="flex h-full min-h-0">
      {/* Conversations List Pane */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-white/[0.08] bg-[#0F1218] lg:flex">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <span className="text-xs font-medium text-[#98A2B3]">Sessions</span>
          <button
            type="button"
            onClick={onNewConversation}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#E6E9EF] transition-colors hover:bg-white/[0.06] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.map((conv) => {
            const active = conv.id === activeConversation?.id;
            return (
              <div
                key={conv.id}
                onClick={() => onSelectConversation(conv.id)}
                className={`group flex items-start justify-between gap-2 rounded-md px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? "bg-[#191E28] text-[#F3F6FA]"
                    : "text-[#98A2B3] hover:bg-white/[0.04] hover:text-[#E6E9EF]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">
                    {conv.title || "Untitled session"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#667085] tabular-nums">
                    {conv.messages.length} msgs ·{" "}
                    {new Date(conv.updatedAt).toLocaleDateString([], {
                      month: "short",
                      day: "numeric",
                    })}
                  </div>
                </div>
                {conversations.length > 1 && (
                  <button
                    type="button"
                    aria-label="Delete session"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteConversation(conv.id);
                    }}
                    className="rounded p-1 text-[#667085] opacity-0 transition-opacity hover:bg-white/[0.06] hover:text-red-400 group-hover:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="border-t border-white/[0.08] px-4 py-3 text-[11px] text-[#667085]">
          <div className="flex items-center justify-between">
            <span>Attached files</span>
            <span className="font-mono tabular-nums text-[#98A2B3]">
              {attachedFiles.length}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span>Enabled plugins</span>
            <span className="font-mono tabular-nums text-[#98A2B3]">
              {enabledPlugins.length}
            </span>
          </div>
        </div>
      </aside>

      {/* Primary Chat Thread */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0B0D11]">
        {/* Contextual Session Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0D1016] px-5 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <label className="sr-only" htmlFor="chat-model-select">
              Active Model
            </label>
            <select
              id="chat-model-select"
              value={activeModel.id}
              onChange={(e) => onSelectModel(e.target.value)}
              className="max-w-[260px] truncate rounded-md border border-white/[0.1] bg-[#141821] px-2.5 py-1.5 text-xs font-medium text-[#E6E9EF] outline-none focus:border-emerald-500/60"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id} className="bg-[#141821]">
                  {m.name} ({m.backend.toUpperCase()})
                </option>
              ))}
            </select>

            <span className="text-xs text-[#667085] hidden sm:inline">·</span>

            <label className="sr-only" htmlFor="chat-prompt-select">
              System Prompt
            </label>
            <select
              id="chat-prompt-select"
              value={activePrompt?.id ?? prompts[0]?.id ?? ""}
              onChange={(e) => onSelectPrompt(e.target.value)}
              className="max-w-[220px] truncate rounded-md border border-white/[0.08] bg-transparent px-2 py-1.5 text-xs text-[#98A2B3] outline-none hover:bg-white/[0.04] focus:border-emerald-500/60"
            >
              {prompts.map((p) => (
                <option key={p.id} value={p.id} className="bg-[#141821]">
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowToolBar((v) => !v);
                setShowFilePicker(false);
              }}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showToolBar
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-white/[0.08] text-[#98A2B3] hover:bg-white/[0.05] hover:text-[#E6E9EF]"
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>Run Plugin ({enabledPlugins.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowFilePicker((v) => !v);
                setShowToolBar(false);
              }}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showFilePicker || attachedFiles.length > 0
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-white/[0.08] text-[#98A2B3] hover:bg-white/[0.05] hover:text-[#E6E9EF]"
              }`}
            >
              <Paperclip className="h-3.5 w-3.5" />
              <span>Attach ({attachedFiles.length})</span>
            </button>
          </div>
        </div>

        {/* Optional File Picker Strip */}
        {showFilePicker && (
          <div className="border-b border-white/[0.08] bg-[#11141B] px-5 py-3">
            <div className="mb-2 flex items-center justify-between text-xs text-[#98A2B3]">
              <span>Select local workspace files to include in chat context</span>
              <button
                type="button"
                onClick={() => setShowFilePicker(false)}
                className="text-[#667085] hover:text-[#E6E9EF] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {files.length === 0 ? (
              <p className="text-xs text-[#667085]">
                No files in workspace yet. Create or upload files in the Files tab.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {files.map((f) => {
                  const selected =
                    activeConversation?.attachedFileIds.includes(f.id) ?? false;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onToggleAttachFile(f.id)}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                          : "border-white/[0.08] bg-[#161A23] text-[#98A2B3] hover:border-white/[0.16] hover:text-[#E6E9EF]"
                      }`}
                    >
                      {f.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Optional Quick Plugin Strip */}
        {showToolBar && (
          <div className="border-b border-white/[0.08] bg-[#11141B] px-5 py-3">
            <div className="mb-2 flex items-center justify-between text-xs text-[#98A2B3]">
              <span>Execute an enabled plugin and insert its JSON output into chat</span>
              <button
                type="button"
                onClick={() => setShowToolBar(false)}
                className="text-[#667085] hover:text-[#E6E9EF] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {enabledPlugins.length === 0 ? (
              <p className="text-xs text-[#667085]">
                No plugins enabled. Enable tools in the Plugins tab.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {enabledPlugins.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onQuickRunPlugin(p.id);
                      setShowToolBar(false);
                    }}
                    className="rounded-md border border-white/[0.1] bg-[#161A23] px-3 py-1.5 text-xs font-mono text-[#E6E9EF] transition-colors hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-5 py-6">
          <div className="mx-auto max-w-3xl space-y-6">
            {(!activeConversation || activeConversation.messages.length === 0) && (
              <div className="py-12">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.1] bg-[#141821] text-emerald-400">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <h2 className="text-xl font-semibold text-[#F3F6FA]">
                  Start a private session
                </h2>
                <p className="mt-1.5 max-w-xl text-sm text-[#98A2B3]">
                  Routing through{" "}
                  <span className="font-medium text-[#E6E9EF]">
                    {activeModel.name}
                  </span>{" "}
                  ({activeModel.backend}). Markdown, code execution, attached files,
                  and enabled tool plugins stay encrypted locally when your vault is
                  locked.
                </p>
                <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => onSendMessage(sample)}
                      className="rounded-lg border border-white/[0.08] bg-[#11141B] p-3.5 text-left text-xs leading-relaxed text-[#CBD2DF] transition-colors hover:border-white/[0.16] hover:bg-[#161A23] cursor-pointer"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeConversation?.messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                >
                  <div className="mb-1.5 flex items-center gap-2 text-[11px] text-[#667085]">
                    <span className="font-medium text-[#98A2B3]">
                      {isUser ? "You" : msg.modelName || activeModel.name}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {!isUser && msg.backend && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#667085]">
                          {msg.backend}
                        </span>
                      </>
                    )}
                  </div>

                  {isUser ? (
                    <div className="max-w-[85%] rounded-lg border border-white/[0.08] bg-[#171C26] px-4 py-3 text-[14.5px] leading-relaxed text-[#F3F6FA] whitespace-pre-wrap">
                      {msg.attachedFileNames && msg.attachedFileNames.length > 0 && (
                        <div className="mb-2 text-[11px] font-mono text-emerald-300/90">
                          Attached: {msg.attachedFileNames.join(", ")}
                        </div>
                      )}
                      {msg.content}
                    </div>
                  ) : msg.error ? (
                    <div className="flex w-full items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    </div>
                  ) : (
                    <div className="w-full">
                      {msg.content ? (
                        <MarkdownRenderer
                          content={msg.content}
                          onRunPython={onRunPython}
                        />
                      ) : (
                        <div className="flex items-center gap-2 text-sm text-[#98A2B3]">
                          <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Generating response...</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-white/[0.08] bg-[#0D1016] px-5 py-3.5">
          <div className="mx-auto max-w-3xl">
            {attachedFiles.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#98A2B3]">
                <span>Context:</span>
                {attachedFiles.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onToggleAttachFile(f.id)}
                    className="flex items-center gap-1 rounded bg-[#161A23] px-2 py-0.5 font-mono text-[11px] text-emerald-300 hover:bg-white/[0.08] cursor-pointer"
                  >
                    <span>{f.name}</span>
                    <X className="h-3 w-3" />
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              className="flex items-end gap-2.5 rounded-lg border border-white/[0.1] bg-[#141821] p-2 focus-within:border-emerald-500/50"
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
                }}
                onKeyDown={handleKeyDown}
                placeholder={`Message ${activeModel.name}... (Shift+Enter for newline)`}
                className="max-h-[180px] min-h-[36px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-[#F3F6FA] placeholder-[#667085] outline-none"
              />
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStopStreaming}
                  className="flex h-9 items-center gap-1.5 rounded-md bg-red-500/20 px-3.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/30 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="flex h-9 items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 text-xs font-semibold text-[#062118] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
