import os
from dataclasses import dataclass, field
from pathlib import Path

import torch


@dataclass
class Settings:
    base_dir: Path = Path(__file__).resolve().parent.parent
    story_dir: Path = field(init=False)
    voices_dir: Path = field(init=False)
    output_dir: Path = field(init=False)
    static_dir: Path = field(init=False)

    model_name: str = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"
    sample_rate: int = 24000
    batch_size: int = int(os.environ.get("TTS_BATCH_SIZE", "4"))
    device: str = "cuda:0" if torch.cuda.is_available() else "cpu"
    dtype: torch.dtype = torch.bfloat16 if torch.cuda.is_available() else torch.float32

    def __post_init__(self):
        self.story_dir = self.base_dir / "story"
        self.voices_dir = self.base_dir / "voices"
        self.output_dir = self.base_dir / "output"
        self.static_dir = self.base_dir / "static"

        self.voices_dir.mkdir(exist_ok=True)
        self.output_dir.mkdir(exist_ok=True)


settings = Settings()
