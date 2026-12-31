import { useRef, useState } from "react";
import {
  Download,
  FileCode,
  FileJson,
  FileText,
  Paperclip,
  Play,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import type { WorkspaceFile } from "../types/suite";
import { MarkdownRenderer } from "./MarkdownRenderer";

interface FilesViewProps {
  files: WorkspaceFile[];
  attachedFileIds: string[];
  onSaveFile: (file: WorkspaceFile) => void;
  onCreateFile: (name: string, language: WorkspaceFile["language"], content?: string) => WorkspaceFile;
  onDeleteFile: (id: string) => void;
  onToggleAttachToChat: (id: string) => void;
  onRunFileInPython: (file: WorkspaceFile) => void;
}

function inferLanguage(filename: string): WorkspaceFile["language"] {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".js") || lower.endsWith(".ts")) return "javascript";
  return "text";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FilesView({
  files,
  attachedFileIds,
  onSaveFile,
  onCreateFile,
  onDeleteFile,
  onToggleAttachToChat,
  onRunFileInPython,
}: FilesViewProps) {
  const [selectedId, setSelectedId] = useState<string>(files[0]?.id ?? "");
  const [newFileName, setNewFileName] = useState("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [mdMode, setMdMode] = useState<"edit" | "preview">("edit");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedFile =
    files.find((f) => f.id === selectedId) ?? files[0] ?? null;

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    for (const file of Array.from(fileList)) {
      const content = await file.text();
      const created = onCreateFile(file.name, inferLanguage(file.name), content);
      setSelectedId(created.id);
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFileName.trim();
    if (!cleaned) return;
    const created = onCreateFile(cleaned, inferLanguage(cleaned), "");
    setSelectedId(created.id);
    setNewFileName("");
    setShowNewForm(false);
  };

  const handleDownload = (file: WorkspaceFile) => {
    const blob = new Blob([file.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fileIcon = (lang: WorkspaceFile["language"]) => {
    if (lang === "python" || lang === "javascript") {
      return <FileCode className="h-4 w-4 shrink-0 text-emerald-400" />;
    }
    if (lang === "json") {
      return <FileJson className="h-4 w-4 shrink-0 text-amber-300" />;
    }
    return <FileText className="h-4 w-4 shrink-0 text-[#98A2B3]" />;
  };

  return (
    <div className="flex h-full min-h-0">
      {/* File Tree */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-white/[0.08] bg-[#0F1218]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <span className="text-xs font-medium text-[#98A2B3]">
            Workspace Files
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload local file"
              className="rounded p-1.5 text-[#98A2B3] hover:bg-white/[0.06] hover:text-[#E6E9EF] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              title="Create new file"
              className="rounded p-1.5 text-[#98A2B3] hover:bg-white/[0.06] hover:text-[#E6E9EF] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              handleUploadFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {showNewForm && (
          <form
            onSubmit={handleCreateSubmit}
            className="border-b border-white/[0.08] bg-[#131720] p-3"
          >
            <input
              type="text"
              autoFocus
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="analysis.py or notes.md"
              className="w-full rounded-md border border-white/[0.12] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-xs text-[#E6E9EF] outline-none focus:border-emerald-500/60"
            />
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="px-2 py-1 text-xs text-[#98A2B3] hover:text-[#E6E9EF] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-[#062118] hover:bg-emerald-400 cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        )}

        <div
          className="flex-1 overflow-y-auto p-2 space-y-1"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleUploadFiles(e.dataTransfer.files);
          }}
        >
          {files.length === 0 ? (
            <div className="p-4 text-center text-xs text-[#667085]">
              Drop files here or click Upload to store them locally in your browser.
            </div>
          ) : (
            files.map((file) => {
              const active = selectedFile?.id === file.id;
              const attached = attachedFileIds.includes(file.id);
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(file.id);
                    setMdMode("edit");
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? "bg-[#1A202C] text-[#F3F6FA]"
                      : "text-[#98A2B3] hover:bg-white/[0.04] hover:text-[#E6E9EF]"
                  }`}
                >
                  {fileIcon(file.language)}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-xs">{file.name}</div>
                    <div className="text-[11px] text-[#667085] tabular-nums">
                      {formatBytes(file.sizeBytes)}
                      {attached ? " · Attached" : ""}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* File Editor */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0B0D11]">
        {selectedFile ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0D1016] px-5 py-2.5">
              <div className="min-w-0">
                <div className="truncate font-mono text-sm font-medium text-[#F3F6FA]">
                  {selectedFile.name}
                </div>
                <div className="text-[11px] text-[#667085] tabular-nums">
                  {selectedFile.language} · {formatBytes(selectedFile.sizeBytes)} ·
                  Updated {new Date(selectedFile.updatedAt).toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {selectedFile.language === "markdown" && (
                  <div className="flex rounded-md border border-white/[0.08] bg-[#141821] p-0.5">
                    <button
                      type="button"
                      onClick={() => setMdMode("edit")}
                      className={`rounded px-2.5 py-1 text-xs cursor-pointer ${
                        mdMode === "edit"
                          ? "bg-[#222836] text-[#F3F6FA]"
                          : "text-[#98A2B3]"
                      }`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setMdMode("preview")}
                      className={`rounded px-2.5 py-1 text-xs cursor-pointer ${
                        mdMode === "preview"
                          ? "bg-[#222836] text-[#F3F6FA]"
                          : "text-[#98A2B3]"
                      }`}
                    >
                      Preview
                    </button>
                  </div>
                )}

                {selectedFile.language === "python" && (
                  <button
                    type="button"
                    onClick={() => onRunFileInPython(selectedFile)}
                    className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#062118] hover:bg-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Run in Python</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleAttachToChat(selectedFile.id)}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    attachedFileIds.includes(selectedFile.id)
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-white/[0.1] text-[#CBD2DF] hover:bg-white/[0.05]"
                  }`}
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>
                    {attachedFileIds.includes(selectedFile.id)
                      ? "Attached"
                      : "Attach to Chat"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDownload(selectedFile)}
                  title="Download file"
                  className="rounded-md border border-white/[0.1] p-1.5 text-[#CBD2DF] hover:bg-white/[0.05] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteFile(selectedFile.id)}
                  title="Delete file"
                  className="rounded-md border border-white/[0.1] p-1.5 text-[#98A2B3] hover:border-red-500/40 hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {selectedFile.language === "markdown" && mdMode === "preview" ? (
              <div className="flex-1 overflow-y-auto px-8 py-6">
                <div className="mx-auto max-w-3xl">
                  <MarkdownRenderer content={selectedFile.content} />
                </div>
              </div>
            ) : (
              <textarea
                value={selectedFile.content}
                onChange={(e) => {
                  const content = e.target.value;
                  onSaveFile({
                    ...selectedFile,
                    content,
                    sizeBytes: new Blob([content]).size,
                    updatedAt: new Date().toISOString(),
                  });
                }}
                spellCheck={false}
                className="flex-1 resize-none bg-[#0B0D11] p-5 font-mono text-[13.5px] leading-relaxed text-[#E6E9EF] outline-none"
              />
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-[#667085]">
            Select or create a file to edit locally.
          </div>
        )}
      </div>
    </div>
  );
}
