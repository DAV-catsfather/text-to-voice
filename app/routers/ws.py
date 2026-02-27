import json
import logging

import numpy as np
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import settings
from app.model import generate_sentence_async, generate_batch_async
from app.story import get_story

logger = logging.getLogger(__name__)

router = APIRouter()

async def send_audio_chunk(ws: WebSocket, wav_array: np.ndarray, index: int, total: int, sentence: str):
    """Helper to send progress and audio PCM to the websocket."""
    # Send progress
    await ws.send_text(json.dumps({
        "type": "progress",
        "current": index + 1,
        "total": total,
        "sentence": sentence,
    }))

    # Convert float32 to int16 PCM
    pcm_int16 = np.clip(wav_array * 32767, -32768, 32767).astype(np.int16)
    pcm_bytes = pcm_int16.tobytes()

    # Send binary PCM
    await ws.send_bytes(pcm_bytes)


@router.websocket("/ws/narrate")
async def ws_narrate(ws: WebSocket):
    await ws.accept()
    try:
        # 1. Receive request
        data = json.loads(await ws.receive_text())
        voice_id = data["voice_id"]
        story_id = data["story_id"]

        # 2. Load story
        story = get_story(story_id)
        if story is None:
            await ws.send_text(json.dumps({"type": "error", "message": f"Story '{story_id}' not found"}))
            await ws.close()
            return

        sentences = story["sentences"]
        total = len(sentences)

        # 3. Send metadata
        await ws.send_text(json.dumps({
            "type": "meta",
            "sample_rate": settings.sample_rate,
            "channels": 1,
            "encoding": "int16le",
            "title": story["title"],
            "total_sentences": total,
        }))

        if total == 0:
            await ws.send_text(json.dumps({"type": "done"}))
            return

        # 4. Strategy: "Gradual Batching" for Gap-less Streaming
        # We start with small batches to build an initial buffer quickly, 
        # then increase batch size to maximize GPU throughput.
        
        current_idx = 0
        # Batch sizes sequence to build buffer: [1, 2, 4, 10, 10, ...]
        batch_sizes = [1, 2, 4] 
        
        while current_idx < total:
            # Determine batch size: use predefined sequence then fallback to 10
            if len(batch_sizes) > 0:
                batch_size = batch_sizes.pop(0)
            else:
                batch_size = 10
            
            # Adjust batch size for remaining sentences
            batch_size = min(batch_size, total - current_idx)
            
            chunk_texts = sentences[current_idx : current_idx + batch_size]
            
            # Generate batch (or single sentence)
            if batch_size == 1:
                wav_array, sr = await generate_sentence_async(chunk_texts[0], voice_id)
                results = [(wav_array, sr)]
            else:
                results = await generate_batch_async(chunk_texts, voice_id)
            
            # Send results sequentially to client
            for j, (wav_array, sr) in enumerate(results):
                await send_audio_chunk(ws, wav_array, current_idx + j, total, chunk_texts[j])
                
            current_idx += batch_size

        # 5. Done
        await ws.send_text(json.dumps({"type": "done"}))

    except WebSocketDisconnect:
        logger.info("WebSocket disconnected")
    except Exception as e:
        logger.exception("WebSocket error")
        try:
            await ws.send_text(json.dumps({"type": "error", "message": str(e)}))
        except Exception:
            pass
