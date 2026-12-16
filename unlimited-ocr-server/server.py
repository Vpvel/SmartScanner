"""
Unlimited-OCR local/remote GPU server wrapper for SmartScanner.
Model: https://github.com/baidu/Unlimited-OCR (MIT license, ~3B BF16).

Exposes:
  GET  /health               -> readiness, device, model id
  POST /ocr                  -> { images: [data_url, ...], prompt? } -> markdown/text
  POST /v1/chat/completions  -> OpenAI-compatible multimodal endpoint

Note: Requires a CUDA GPU (12 GB+ VRAM recommended for BF16).
"""
import base64
import io
import os
import tempfile
import time
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from PIL import Image

MODEL_ID = os.environ.get("UNLIMITED_OCR_MODEL", "baidu/Unlimited-OCR")
DEFAULT_PROMPT = "<image>\nConvert the document to markdown."

app = FastAPI(title="SmartScanner Unlimited-OCR Server", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Lazily loaded Hugging Face model/tokenizer singleton
_model_state: Dict[str, Any] = {
    "model": None,
    "tokenizer": None,
    "device": "uninitialized",
}


class OcrRequest(BaseModel):
    images: List[str] = Field(..., min_length=1, description="Base64 data URLs of scanned pages")
    prompt: Optional[str] = None
    max_new_tokens: int = Field(default=4096, ge=128, le=32768)


class ChatMessageContent(BaseModel):
    type: str
    text: Optional[str] = None
    image_url: Optional[Dict[str, str]] = None


class ChatMessage(BaseModel):
    role: str
    content: Any


class ChatCompletionRequest(BaseModel):
    model: Optional[str] = None
    messages: List[ChatMessage]
    max_tokens: Optional[int] = 4096
    temperature: Optional[float] = 0.0


def decode_data_url_to_image(raw_url: str) -> Image.Image:
    """Decode a base64 image data URL into an RGB PIL Image."""
    value = str(raw_url or "").strip()
    if "," in value and value.startswith("data:"):
        value = value.split(",", 1)[1]
    try:
        image_bytes = base64.b64decode(value)
        return Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image data: {exc}") from exc


def load_unlimited_ocr():
    """Lazy-load baidu/Unlimited-OCR via Hugging Face transformers."""
    if _model_state["model"] is not None:
        return _model_state["model"], _model_state["tokenizer"], _model_state["device"]

    try:
        import torch
        from transformers import AutoModel, AutoTokenizer
    except ImportError as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Missing Python ML dependencies (install requirements.txt): {exc}",
        ) from exc

    has_cuda = torch.cuda.is_available()
    device_name = "cuda" if has_cuda else "cpu"
    dtype = torch.bfloat16 if has_cuda else torch.float32

    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=True)
    model = AutoModel.from_pretrained(
        MODEL_ID,
        trust_remote_code=True,
        use_safetensors=True,
        torch_dtype=dtype,
    ).eval()

    if has_cuda:
        model = model.cuda()

    _model_state["model"] = model
    _model_state["tokenizer"] = tokenizer
    _model_state["device"] = device_name
    return model, tokenizer, device_name


def run_inference_on_images(
    image_list: List[Image.Image],
    prompt_text: str,
) -> str:
    """Run Unlimited-OCR inference and return combined markdown output."""
    model, tokenizer, _ = load_unlimited_ocr()
    page_outputs: List[str] = []

    with tempfile.TemporaryDirectory(prefix="unlimited_ocr_") as temp_dir:
        temp_paths: List[str] = []
        for idx, pil_image in enumerate(image_list):
            page_path = os.path.join(temp_dir, f"page_{idx + 1}.png")
            pil_image.save(page_path, format="PNG")
            temp_paths.append(page_path)

        # Prefer multi-page infer_multi when provided by the loaded model code
        if len(temp_paths) > 1 and hasattr(model, "infer_multi"):
            result = model.infer_multi(
                tokenizer,
                prompt=prompt_text,
                image_files=temp_paths,
                output_path=temp_dir,
            )
            return str(result or "").strip()

        # Otherwise call single-page infer sequentially (works across v1/v2 builds)
        for idx, page_path in enumerate(temp_paths):
            page_prompt = prompt_text or DEFAULT_PROMPT
            result = model.infer(
                tokenizer,
                prompt=page_prompt,
                image_file=page_path,
                output_path=temp_dir,
                save_results=False,
            )
            cleaned = str(result or "").strip()
            if len(temp_paths) > 1:
                page_outputs.append(f"## Page {idx + 1}\n\n{cleaned}")
            else:
                page_outputs.append(cleaned)

    return "\n\n---\n\n".join(page_outputs).strip()


@app.get("/health")
def health():
    cuda_available = False
    try:
        import torch

        cuda_available = bool(torch.cuda.is_available())
    except ImportError:
        cuda_available = False

    return {
        "status": "ok",
        "model": MODEL_ID,
        "loaded": _model_state["model"] is not None,
        "device": _model_state["device"],
        "cuda_available": cuda_available,
    }


@app.post("/ocr")
def ocr_endpoint(payload: OcrRequest):
    started = time.time()
    images = [decode_data_url_to_image(url) for url in payload.images]
    prompt_text = (payload.prompt or DEFAULT_PROMPT).strip()
    markdown_output = run_inference_on_images(images, prompt_text)
    elapsed_ms = int((time.time() - started) * 1000)

    return {
        "model": MODEL_ID,
        "page_count": len(images),
        "markdown": markdown_output,
        "text": markdown_output,
        "elapsed_ms": elapsed_ms,
    }


@app.post("/v1/chat/completions")
def chat_completions(payload: ChatCompletionRequest):
    """OpenAI-compatible multimodal endpoint matching vLLM / SGLang clients."""
    prompt_parts: List[str] = []
    image_urls: List[str] = []

    for msg in payload.messages:
        content = msg.content
        if isinstance(content, str):
            prompt_parts.append(content)
        elif isinstance(content, list):
            for part in content:
                if not isinstance(part, dict):
                    continue
                if part.get("type") == "text" and part.get("text"):
                    prompt_parts.append(str(part["text"]))
                elif part.get("type") == "image_url":
                    url_obj = part.get("image_url") or {}
                    url_val = url_obj.get("url") if isinstance(url_obj, dict) else str(url_obj)
                    if url_val:
                        image_urls.append(str(url_val))

    if not image_urls:
        raise HTTPException(status_code=400, detail="No image_url provided in messages")

    images = [decode_data_url_to_image(url) for url in image_urls]
    prompt_text = "\n".join(prompt_parts).strip() or DEFAULT_PROMPT
    output_text = run_inference_on_images(images, prompt_text)

    return {
        "id": f"unlimited-ocr-{int(time.time())}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": payload.model or MODEL_ID,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": output_text},
                "finish_reason": "stop",
            }
        ],
    }
