import asyncio
import uuid

from fastapi import APIRouter, File, Form, UploadFile

from app.config import settings
from app.schemas import VoiceInfo, VoiceListItem

router = APIRouter(prefix="/api/voices", tags=["voices"])


@router.post("", response_model=VoiceInfo)
async def register_voice(
    audio: UploadFile = File(...),
    ref_text: str = Form(""),
):
    voice_id = f"v_{uuid.uuid4().hex[:8]}"

    wav_path = settings.voices_dir / f"{voice_id}.wav"
    txt_path = settings.voices_dir / f"{voice_id}.txt"

    # Save WAV
    content = await audio.read()
    wav_path.write_bytes(content)

    # Save ref_text
    txt_path.write_text(ref_text, encoding="utf-8")

    # Generate and save voice clone prompt
    from app.model import create_prompt, save_prompt

    prompt = await asyncio.to_thread(create_prompt, str(wav_path), ref_text)
    save_prompt(voice_id, prompt)

    return VoiceInfo(voice_id=voice_id, ref_text=ref_text)


@router.get("", response_model=list[VoiceListItem])
async def list_voices():
    voices = []
    for pkl in sorted(settings.voices_dir.glob("*.pkl")):
        voice_id = pkl.stem
        txt_path = settings.voices_dir / f"{voice_id}.txt"
        ref_text = ""
        if txt_path.exists():
            ref_text = txt_path.read_text(encoding="utf-8").strip()
        voices.append(VoiceListItem(voice_id=voice_id, ref_text=ref_text))
    return voices


@router.delete("/{voice_id}")
async def delete_voice(voice_id: str):
    # Files to delete
    extensions = [".wav", ".txt", ".pkl"]
    for ext in extensions:
        file_path = settings.voices_dir / f"{voice_id}{ext}"
        if file_path.exists():
            file_path.unlink()
    return {"message": f"Voice '{voice_id}' deleted successfully"}
