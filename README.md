# CipherLocal AI Suite

A local AI workbench with Ollama/WebGPU chat, encrypted browser storage, stock
paper trading, Yahoo Finance quotes, and local Backtrader simulations. Paper
orders are simulated in the browser vault; backtests never place orders.

## Run locally

Requirements: Node.js, Python 3, and a local Ollama-compatible server/model for
local Qwen chat.

```sh
npm install
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r quant/requirements.txt
npm run dev
```

Open the address printed by the server (default `http://127.0.0.1:3000`). The
server binds to loopback only. Set `PYTHON` if Python is not available as
`python3`, and `PORT` to change the local app port.

The default chat model is Huihui Qwen3.5 4B Abliterated (Q4_K_M GGUF), served by
Ollama at `http://127.0.0.1:11434`. Create an Ollama model from the local GGUF:

```sh
printf 'FROM /absolute/path/Huihui-Qwen3.5-4B-abliterated.Q4_K_M.gguf\n' > Modelfile
ollama create huihui-qwen3.5-4b-abliterated -f Modelfile
```

The existing abliterated Qwen2.5 3B/7B/14B and coder models remain available in
Model Hub. Cloud Gemini remains optional and requires `GEMINI_API_KEY` only when
a cloud model is selected.

## Stock backtests

The Backtest view requests daily historical bars from Yahoo Finance through the
local app, then runs the SMA-crossover simulation in `quant/backtest.py` using
Backtrader in a normal local Python process. Configure the symbol, date range,
starting cash, fast/slow moving-average periods, and share size. The result
includes ending value, total return, maximum drawdown, and executed trades.

Backtests do not modify the paper portfolio. A trade is copied into the paper
ledger only when you click **Apply as paper order**; it uses the current Yahoo
quote, not the historical fill price. No brokerage connection or live-order
path is included.

The Automation view can also run the selected local Ollama Qwen model every five
minutes while the app is open. It is paper-only, uses a stock allowlist, starts
with a $25 per-order cap and a $100 daily portfolio-loss stop, and includes a
stop control. These defaults are configurable in the UI; there is no Robinhood
connection or real-order execution.

## Checks

```sh
npm run lint
npm run build
```

## Google Cloud Run deployment

The Cloud Run image includes the Express app, Vite build, Python 3, and
Backtrader. It does not include the GGUF file or Ollama; local Qwen inference
continues to run on each user's machine. Portfolio data remains in that
browser's IndexedDB and is not shared across users or devices.

Build and smoke-test the container locally:

```sh
npm install
docker build -t cipherlocal-ai-suite .
docker run --rm -p 127.0.0.1:8080:8080 cipherlocal-ai-suite
```

For a private deployment, create a Google Cloud project with billing enabled,
enable Cloud Run, Cloud Build, and Artifact Registry, then deploy with
unauthenticated access disabled:

```sh
gcloud auth login
gcloud config set project PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
gcloud run deploy cipherlocal-ai-suite \
  --source . \
  --project PROJECT_ID \
  --region REGION \
  --no-allow-unauthenticated
```

Configure the service behind Google sign-in using Identity-Aware Proxy (IAP),
and grant access only to your Google account. Do not expose the Cloud Run
service directly before IAP is configured. The deployer needs permissions to
build and deploy Cloud Run services and configure IAP.

Set `GEMINI_API_KEY` only if you intend to use cloud Gemini; local Qwen does not
need it. To use local Ollama from the Cloud Run-hosted page, configure Ollama's
allowed browser origins for the exact HTTPS app domain. A browser on another
device can only reach Ollama running on that same device, not Ollama on the
Cloud Run container.

There is no Robinhood integration in this app. Paper automation remains local
to the browser ledger and does not send brokerage orders.
