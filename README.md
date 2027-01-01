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

The Automation view runs local-Qwen paper trading only. The separate Live Broker
view controls the optional `rh-executor` service. That service is disarmed by
default and uses a fixed ticker allowlist, $50 stock orders, $500 maximum option
premium per order, up to five option contracts per order, and a $100
daily-equity-loss stop. Portfolio caps are $5,000 long stocks ($1,500 per
symbol), $2,500 total long-option premium at risk, $7,500 combined exposure,
and at least $2,500 cash reserve. Each cap is further bounded by 50% / 15% /
25% / 75% / 25% of current account equity respectively. The daily-loss check
runs on each scheduled cycle; it disarms new orders and cancels tracked pending
orders but does not liquidate positions. Options are buy-to-open only, must meet
the configured open-interest/volume/spread checks, use limit orders, and are
canceled after 60 seconds when cancellation can be confirmed. Stock orders are
limit-only and use broker-supported all-day sessions.
The `robin_stocks` package is a third-party wrapper, not an official Robinhood
SDK; its login and endpoints may change or be restricted. This integration is
not suitable for unattended production use without testing and ongoing review.

Short stock sales are deliberately not implemented: the inspected
`robin_stocks==3.3.1` API exposes stock buy/sell orders but no explicit
short-sale operation. A normal sell is only permitted against a verified long
position. No short options, crypto, or options spreads are submitted.
Long option positions are not automatically closed by the current executor;
monitor them in Robinhood and close them manually. Option premium is multiplied
by 100 per contract, so a $50 request can only buy a contract priced at or below
$0.50 per share; the $500 option cap is additionally constrained by portfolio
limits and cash reserve.

## Checks

```sh
npm run lint
npm run build
```

## Google Cloud Run deployment

The Cloud Run image includes the Express app, Vite build, Python 3, and
Backtrader. The app can optionally call a private Ollama GPU service and private
Robinhood executor. Cloud-hosted model inference and broker execution are
separate services; neither uses the browser's local Ollama. Portfolio data for
paper trading remains in that browser's IndexedDB and is not shared across
users or devices.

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

Set `GEMINI_API_KEY` only if you intend to use cloud Gemini. For hosted Qwen,
build and deploy `ollama-brain/Dockerfile` to a private Cloud Run service with
GPU support. The Docker build pulls the configured Ollama model into the image;
verify the `OLLAMA_MODEL` tag in the Dockerfile against the Ollama registry
before deployment. The executor service account needs `roles/run.invoker` on
`ollama-brain`. A scale-to-zero GPU service can have slow cold starts and may
exceed a $100/month budget depending on usage and regional GPU pricing; a Cloud
Billing budget alert is not a hard spend cap.

To deploy `rh-executor`, create private Cloud Storage buckets for broker state
and the Robinhood session-token volume. Grant the executor service account
object read/write access to those buckets. Create `RH_USERNAME`, `RH_PASSWORD`,
and `RH_TOTP_SECRET` secrets in Secret Manager, and grant the executor service
account access only to those secrets. Do not put credentials in the repository,
browser, build arguments, or logs. Deploy the executor from `rh-executor/` with
unauthenticated access disabled, one instance, concurrency one, a 300-second
request timeout, `BROKER_STATE_BUCKET`, the private `OLLAMA_URL`, the private
token-volume mount, the Secret Manager values, and:

Set `LIVE_TRADING_ENABLED=true` to expose the guarded live controls. The executor's
persistent state still starts disarmed; a human must explicitly arm it in the
Live Broker panel after reviewing the account and reconciling Robinhood orders.
Set `LIVE_TRADING_ENABLED=false` at any time to disable new trade cycles.

Mount the token bucket at `/mnt/rh-tokens`; set the secrets as environment
variables from Secret Manager. Before enabling live execution, verify read-only
account fields and model connectivity. The executor reserves scheduled cycle IDs
before submitting orders and does not automatically retry an ambiguous order.
Unresolved orders block re-arming and require manual reconciliation in Robinhood.

Grant `roles/run.invoker` on the executor only to the frontend service account
and a dedicated Cloud Scheduler service account. Configure the frontend service
with `BROKER_EXECUTOR_URL` and `BROKER_OPERATOR_EMAIL`; the app proxy requires
the IAP-authenticated email to match that operator. Create a Scheduler job to
POST `/tick` every 15 minutes on weekdays in `America/New_York`, using OIDC for
the dedicated scheduler service account and zero retries. This evaluates
throughout weekdays, including extended-session hours; stale bars or unsupported
broker sessions fail closed. The request deadline must accommodate the
60-second order monitor. The app's **Live Broker** panel first offers a
read-only connection check, then displays the limits and requires explicit
confirmation to arm. The server-side emergency stop persists in the state
bucket.

The executor defaults `LIVE_TRADING_ENABLED` to true when the variable is
unset, but its persistent state defaults to stopped. Verify the private model,
read-only account snapshot, order-state handling, and cancellation behavior
before manually arming. This is a third-party wrapper and not an official
Robinhood API; an armed scheduler can place real orders. Keep the service
private behind Cloud Run IAM and the app behind IAP. Paper trading and
Backtrader remain available without broker credentials.
