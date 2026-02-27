"""TTS model layer: qwen-tts native batch inference."""

import asyncio
import logging
import pickle
from pathlib import Path

import numpy as np

from app.config import settings

logger = logging.getLogger(__name__)

_model = None
_lock = asyncio.Lock()


def load_model():
    """Load qwen-tts model (called once at startup)."""
    global _model
    import torch
    from qwen_tts import Qwen3TTSModel

    logger.info(
        "Loading %s on %s (%s)...", settings.model_name, settings.device, settings.dtype
    )
    _model = Qwen3TTSModel.from_pretrained(
        settings.model_name,
        device_map=settings.device,
        dtype=settings.dtype,
    )
    
    logger.info("Model loaded.")


def create_prompt(ref_audio_path: str, ref_text: str = ""):
    """Create voice clone prompt (called once per voice registration)."""
    use_x_vector_only = not ref_text
    return _model.create_voice_clone_prompt(
        ref_audio=ref_audio_path,
        ref_text=ref_text or None,
        x_vector_only_mode=use_x_vector_only,
    )


def save_prompt(voice_id: str, prompt):
    """Save prompt to pkl file."""
    pkl_path = settings.voices_dir / f"{voice_id}.pkl"
    with open(pkl_path, "wb") as f:
        pickle.dump(prompt, f)


def load_prompt(voice_id: str):
    """Load saved prompt from pkl file."""
    pkl_path = settings.voices_dir / f"{voice_id}.pkl"
    if not pkl_path.exists():
        raise FileNotFoundError(f"Prompt not found: {pkl_path}")
    with open(pkl_path, "rb") as f:
        return pickle.load(f)


async def generate_batch_async(
    texts: list[str],
    voice_id: str,
) -> list[tuple[np.ndarray, int]]:
    """Batch TTS generation. Uses Lock to serialize GPU access."""
    prompt = load_prompt(voice_id)
    async with _lock:
        wavs, sr = await asyncio.to_thread(
            _model.generate_voice_clone,
            text=texts,
            language="Korean",
            voice_clone_prompt=prompt,
            max_new_tokens=2048,
        )
    return [(wav, sr) for wav in wavs]


async def generate_sentence_async(
    text: str,
    voice_id: str,
) -> tuple[np.ndarray, int]:
    """Single sentence TTS (for WebSocket streaming)."""
    results = await generate_batch_async([text], voice_id)
    return results[0]
