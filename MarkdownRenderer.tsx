import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, Play, Loader2 } from "lucide-react";
import type { PythonRunResult } from "../types/suite";

interface MarkdownRendererProps {
  content: string;
  onRunPython?: (code: string) => Promise<PythonRunResult>;
}

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  try {
    const u = new URL(href, window.location.origin);
    return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "mailto:";
  } catch {
    return false;
  }
}

function CodeBlock({
  language,
  code,
  onRunPython,
}: {
  language: string;
  code: string;
  onRunPython?: (code: string) => Promise<PythonRunResult>;
}) {
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState(false);
  const [pyResult, setPyResult] = useState<PythonRunResult | null>(null);

  const isPython = ["python", "py", "python3"].includes(language.toLowerCase());

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRun = async () => {
    if (!onRunPython || running) return;
    setRunning(true);
    try {
      const res = await onRunPython(code);
      setPyResult(res);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0D1016]">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#141821] px-3 py-1.5 text-xs text-[#98A2B3]">
        <span className="font-mono">{language || "code"}</span>
        <div className="flex items-center gap-2">
          {isPython && onRunPython && (
            <button
              type="button"
              onClick={handleRun}
              disabled={running}
              className="flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-emerald-400 transition-colors hover:bg-emerald-500/10 hover:text-emerald-300 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {running ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              <span>{running ? "Running" : "Run in Python"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 rounded px-2 py-1 text-xs text-[#98A2B3] transition-colors hover:bg-white/[0.06] hover:text-[#E6E9EF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono text-[#E6E9EF]">
        <code>{code}</code>
      </pre>
      {pyResult && (
        <div className="border-t border-white/[0.08] bg-[#090B0F] px-3.5 py-2.5 text-xs font-mono">
          <div className="mb-1 flex items-center justify-between text-[#667085]">
            <span>Python Output</span>
            <span className="tabular-nums">{pyResult.durationMs} ms</span>
          </div>
          {pyResult.stdout && (
            <pre className="whitespace-pre-wrap text-emerald-300">{pyResult.stdout}</pre>
          )}
          {pyResult.stderr && (
            <pre className="whitespace-pre-wrap text-amber-300">{pyResult.stderr}</pre>
          )}
          {pyResult.result !== undefined && pyResult.result !== "None" && (
            <pre className="mt-1 whitespace-pre-wrap text-[#E6E9EF]">
              {"=> "}
              {pyResult.result}
            </pre>
          )}
          {pyResult.error && (
            <pre className="whitespace-pre-wrap text-red-400">{pyResult.error}</pre>
          )}
          {!pyResult.stdout &&
            !pyResult.stderr &&
            !pyResult.error &&
            (pyResult.result === undefined || pyResult.result === "None") && (
              <span className="text-[#667085]">Executed with no stdout.</span>
            )}
        </div>
      )}
    </div>
  );
}

export function MarkdownRenderer({ content, onRunPython }: MarkdownRendererProps) {
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) =>
            isSafeHref(href) ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-400 underline underline-offset-2 hover:text-emerald-300"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          code: ({ className, children }) => {
            const match = /language-([a-zA-Z0-9_+-]+)/.exec(className || "");
            const raw = String(children ?? "").replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return (
                <CodeBlock
                  language={match?.[1] ?? "text"}
                  code={raw}
                  onRunPython={onRunPython}
                />
              );
            }
            return <code>{children}</code>;
          },
          pre: ({ children }) => <>{children}</>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
