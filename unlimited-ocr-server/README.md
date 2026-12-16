# Unlimited-OCR Server for SmartScanner

Connects [SmartScanner](https://github.com/Vpvel/SmartScanner) to Baidu's open-source **`baidu/Unlimited-OCR`** (MIT license, ~3B BF16 Vision-Language Model with Reference Sliding Window Attention / R-SWA for long-horizon multi-page document parsing).

Source: https://github.com/baidu/Unlimited-OCR

> **Hardware note:** `baidu/Unlimited-OCR` requires **~8–9 GB VRAM in BF16** (12 GB+ NVIDIA GPU recommended). It cannot run natively inside the browser via ONNX/WASM, so SmartScanner proxies requests through `scanner-bridge` (`:3920`) to any GPU server running one of the options below.

## Option A — vLLM (Recommended for production)

```bash
vllm serve baidu/Unlimited-OCR \
  --trust-remote-code \
  --logits_processors vllm.model_executor.models.unlimited_ocr:NGramPerReqLogitsProcessor \
  --no-enable-prefix-caching \
  --mm-processor-cache-gb 0 \
  --tensor-parallel-size 1 \
  --port 8000
```

Then in SmartScanner **Settings → Unlimited-OCR Server**, keep:
- **Server URL:** `http://127.0.0.1:8000` (or your remote GPU server URL)
- **Model ID:** `baidu/Unlimited-OCR`
- **API Mode:** `auto` or `openai`

## Option B — Local Python FastAPI Wrapper (`server.py`)

```bash
python -m venv .venv
.venv\Scripts\activate      # Windows (or source .venv/bin/activate on Linux)
pip install -r requirements.txt
uvicorn server:app --host 127.0.0.1 --port 8000
```

Environment variables (optional):
- `UNLIMITED_OCR_MODEL=baidu/Unlimited-OCR` (or `baidu/Unlimited-OCR-2`)
- On the SmartScanner bridge side (`scanner-bridge`):
  - `UNLIMITED_OCR_URL=http://127.0.0.1:8000`
  - `UNLIMITED_OCR_API_KEY=<optional bearer token>` (never exposed to browser)

## Verify

```bash
curl http://127.0.0.1:8000/health
```

Then open SmartScanner → **Settings** → **Unlimited-OCR Server** → click **Test Connection**.
