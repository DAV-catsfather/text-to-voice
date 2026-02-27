import asyncio
import json
import logging
import time
import uuid
from datetime import datetime

import numpy as np
import soundfile as sf
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, StreamingResponse

from app.config import settings
from app.model import generate_batch_async
from app.schemas import BatchRequest, BatchResponse
from app.story import get_story

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/batch", tags=["batch"])

# In-memory batch job state
_jobs: dict[str, dict] = {}


def _get_job(batch_id: str) -> dict:
    if batch_id not in _jobs:
        raise HTTPException(status_code=404, detail=f"Batch '{batch_id}' not found")
    return _jobs[batch_id]


async def _run_batch(batch_id: str, voice_id: str, story_ids: list[str]):
    job = _jobs[batch_id]

    batch_dir = settings.output_dir / batch_id
    batch_dir.mkdir(parents=True, exist_ok=True)

    total_start = time.time()

    # -- Collect all sentences across all stories (flatten) --
    story_data: dict[str, dict] = {}
    all_tasks = []  # (story_id, sentence_idx, sentence_text)

    for story_id in story_ids:
        story = get_story(story_id)
        if story is None:
            job["stories"][story_id] = {
                "status": "error",
                "message": f"Story '{story_id}' not found",
            }
            continue

        sentences = story["sentences"]
        total_sentences = len(sentences)
        story_data[story_id] = {
            "sentences": sentences,
            "title": story["title"], # Store title
            "total": total_sentences,
            "results": [None] * total_sentences,
            "completed": 0,
            "start_time": time.time(),
        }
        job["stories"][story_id] = {
            "status": "generating",
            "current_sentence": 0,
            "total_sentences": total_sentences,
            "elapsed_sec": 0.0,
            "title": story["title"], # Pass title to UI
        }

        for idx, text in enumerate(sentences):
            all_tasks.append((story_id, idx, text))

    # -- Length Bucketing (Smart Batching) --
    # Sort tasks by sentence length (descending) to group similar lengths together.
    # This prevents short sentences from waiting for long sentences in the same batch,
    # drastically reducing padding overhead and speeding up overall generation.
    all_tasks.sort(key=lambda x: len(x[2]), reverse=True)

    # -- Process in batch_size chunks --
    BATCH = settings.batch_size
    for i in range(0, len(all_tasks), BATCH):
        chunk = all_tasks[i : i + BATCH]
        texts = [t[2] for t in chunk]
        try:
            results = await generate_batch_async(texts, voice_id)
            for (sid, idx, _), (wav, sr) in zip(chunk, results):
                story_data[sid]["results"][idx] = (wav, sr)
                story_data[sid]["completed"] += 1
                job["stories"][sid]["current_sentence"] = story_data[sid]["completed"]
                job["stories"][sid]["elapsed_sec"] = round(
                    time.time() - story_data[sid]["start_time"], 1
                )
        except Exception:
            logger.exception(
                "Failed to generate batch chunk %d-%d", i, i + len(chunk)
            )
            for sid, idx, _ in chunk:
                story_data[sid]["results"][idx] = (
                    np.zeros(settings.sample_rate // 2, dtype=np.float32),
                    settings.sample_rate,
                )
                story_data[sid]["completed"] += 1
                job["stories"][sid]["current_sentence"] = story_data[sid]["completed"]

    # -- Save per-story WAV files --
    per_story: list[dict] = []
    for story_id, sd in story_data.items():
        pcm_chunks = [r[0] for r in sd["results"]]
        sr = sd["results"][0][1]
        full_audio = np.concatenate(pcm_chunks)
        wav_path = batch_dir / f"{story_id}.wav"
        sf.write(str(wav_path), full_audio, sr)

        story_elapsed = time.time() - sd["start_time"]
        job["stories"][story_id] = {
            "status": "done",
            "current_sentence": sd["total"],
            "total_sentences": sd["total"],
            "elapsed_sec": round(story_elapsed, 1),
            "file_size_mb": round(wav_path.stat().st_size / (1024 * 1024), 2),
        }
        per_story.append({
            "story_id": story_id,
            "elapsed_sec": round(story_elapsed, 1),
        })

    total_elapsed = time.time() - total_start
    job["status"] = "done"
    job["total_elapsed_sec"] = round(total_elapsed, 1)
    job["per_story"] = per_story


@router.post("/narrate", response_model=BatchResponse)
async def start_batch(req: BatchRequest):
    batch_id = f"b_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:4]}"

    _jobs[batch_id] = {
        "status": "processing",
        "voice_id": req.voice_id,
        "story_ids": req.story_ids,
        "stories": {sid: {"status": "waiting"} for sid in req.story_ids},
        "total_elapsed_sec": None,
        "per_story": None,
    }

    asyncio.create_task(_run_batch(batch_id, req.voice_id, req.story_ids))

    return BatchResponse(
        batch_id=batch_id,
        status="processing",
        total_stories=len(req.story_ids),
    )


@router.get("/{batch_id}/progress")
async def batch_progress(batch_id: str):
    job = _get_job(batch_id)

    async def event_stream():
        while True:
            # Send current state for each story
            for story_id in job["story_ids"]:
                story_state = job["stories"].get(story_id, {})
                event_data = {"story_id": story_id, **story_state}
                yield f"data: {json.dumps(event_data, ensure_ascii=False)}\n\n"

            # Check if batch is done
            if job["status"] == "done":
                done_event = {
                    "type": "batch_done",
                    "total_elapsed_sec": job["total_elapsed_sec"],
                    "per_story": job["per_story"],
                }
                yield f"data: {json.dumps(done_event, ensure_ascii=False)}\n\n"
                return

            await asyncio.sleep(0.5)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/{batch_id}/files/{story_id}.wav")
async def download_file(batch_id: str, story_id: str):
    job = _get_job(batch_id)  # validate batch exists
    wav_path = settings.output_dir / batch_id / f"{story_id}.wav"
    if not wav_path.exists():
        raise HTTPException(status_code=404, detail="File not ready or not found")
    
    # Get title for nice filename
    title = job["stories"].get(story_id, {}).get("title", story_id)
    # Sanitize title for filename
    safe_title = "".join(c for c in title if c.isalnum() or c in (" ", "_")).strip().replace(" ", "_")
    download_filename = f"{story_id}_{safe_title}.wav"

    return FileResponse(
        path=str(wav_path),
        media_type="audio/wav",
        filename=download_filename,
    )
