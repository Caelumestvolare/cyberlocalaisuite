import type {
  MarketQuote,
  PaperPortfolio,
  PythonRunResult,
  WorkspaceFile,
} from "../types/suite";

interface PyodideInstance {
  FS: {
    mkdirTree: (path: string) => void;
    writeFile: (path: string, data: string) => void;
  };
  globals: {
    set: (name: string, value: unknown) => void;
  };
  setStdout: (opts: { batched: (msg: string) => void }) => void;
  setStderr: (opts: { batched: (msg: string) => void }) => void;
  runPythonAsync: (code: string) => Promise<unknown>;
  toPy: (val: unknown) => unknown;
}

declare global {
  interface Window {
    loadPyodide?: (opts: { indexURL: string }) => Promise<PyodideInstance>;
  }
}

const PYODIDE_INDEX = "https://cdn.jsdelivr.net/pyodide/v0.27.4/full/";

let pyodideInstance: PyodideInstance | null = null;
let pyodideLoading: Promise<PyodideInstance> | null = null;

function injectPyodideScript(): Promise<void> {
  if (window.loadPyodide) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-cipherlocal-pyodide="true"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () =>
        reject(new Error("Failed to load Pyodide runtime script."))
      );
      return;
    }
    const script = document.createElement("script");
    script.src = `${PYODIDE_INDEX}pyodide.js`;
    script.async = true;
    script.dataset.cipherlocalPyodide = "true";
    script.onload = () => resolve();
    script.onerror = () =>
      reject(
        new Error(
          "Could not download Pyodide from jsDelivr CDN. Ensure network access is available for first-time caching."
        )
      );
    document.head.appendChild(script);
  });
}

export async function ensurePyodide(
  onStatus?: (msg: string) => void
): Promise<PyodideInstance> {
  if (pyodideInstance) return pyodideInstance;
  if (pyodideLoading) return pyodideLoading;

  pyodideLoading = (async () => {
    onStatus?.("Loading Python WebAssembly runtime...");
    await injectPyodideScript();
    if (!window.loadPyodide) {
      throw new Error("Pyodide loader did not register on window.");
    }
    onStatus?.("Initializing CPython interpreter...");
    const py = await window.loadPyodide({ indexURL: PYODIDE_INDEX });
    pyodideInstance = py;
    onStatus?.("Python runtime ready.");
    return py;
  })();

  try {
    return await pyodideLoading;
  } catch (err) {
    pyodideLoading = null;
    throw err;
  }
}

export function isPyodideLoaded(): boolean {
  return pyodideInstance !== null;
}

export async function runPythonCode(
  code: string,
  options: {
    files?: WorkspaceFile[];
    quotes?: Record<string, MarketQuote>;
    portfolio?: PaperPortfolio;
    onStatus?: (msg: string) => void;
  } = {}
): Promise<PythonRunResult> {
  const started = performance.now();
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];

  try {
    const py = await ensurePyodide(options.onStatus);

    py.setStdout({
      batched: (msg: string) => {
        stdoutLines.push(msg);
      },
    });
    py.setStderr({
      batched: (msg: string) => {
        stderrLines.push(msg);
      },
    });

    // Mount workspace files into /workspace
    if (options.files && options.files.length > 0) {
      py.FS.mkdirTree("/workspace");
      for (const file of options.files) {
        try {
          const safeName = file.name.replace(/[/\\]/g, "_");
          py.FS.writeFile(`/workspace/${safeName}`, file.content);
        } catch {
          // ignore invalid filename
        }
      }
    }

    const contextPayload = {
      quotes: options.quotes ?? {},
      portfolio: options.portfolio ?? null,
      files: (options.files ?? []).map((f) => ({
        name: f.name,
        path: `/workspace/${f.name.replace(/[/\\]/g, "_")}`,
        language: f.language,
      })),
    };
    py.globals.set("CIPHER_CONTEXT", py.toPy(contextPayload));

    const val = await py.runPythonAsync(code);
    const durationMs = Math.round(performance.now() - started);

    return {
      stdout: stdoutLines.join("\n"),
      stderr: stderrLines.join("\n"),
      result: val !== undefined && val !== null ? String(val) : undefined,
      durationMs,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - started);
    return {
      stdout: stdoutLines.join("\n"),
      stderr: stderrLines.join("\n"),
      durationMs,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
