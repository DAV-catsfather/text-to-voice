from fastapi import APIRouter, HTTPException

from app.schemas import StorySummary, StoryDetail
from app.story import list_stories, get_story

router = APIRouter(prefix="/api/stories", tags=["stories"])


@router.get("", response_model=list[StorySummary])
async def get_stories():
    return list_stories()


@router.get("/{story_id}", response_model=StoryDetail)
async def get_story_detail(story_id: str):
    story = get_story(story_id)
    if story is None:
        raise HTTPException(status_code=404, detail=f"Story '{story_id}' not found")
    return story
