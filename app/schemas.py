from pydantic import BaseModel


class VoiceInfo(BaseModel):
    voice_id: str
    ref_text: str


class VoiceListItem(BaseModel):
    voice_id: str
    ref_text: str


class StorySummary(BaseModel):
    id: str
    title: str
    sentence_count: int


class StoryDetail(BaseModel):
    id: str
    title: str
    body: str
    sentences: list[str]
    sentence_count: int


class BatchRequest(BaseModel):
    voice_id: str
    story_ids: list[str]


class BatchResponse(BaseModel):
    batch_id: str
    status: str
    total_stories: int


class BatchStoryProgress(BaseModel):
    story_id: str
    status: str  # "waiting" | "generating" | "done"
    current_sentence: int = 0
    total_sentences: int = 0
    elapsed_sec: float = 0.0


class BatchDone(BaseModel):
    type: str = "batch_done"
    total_elapsed_sec: float
    per_story: list[dict]
