"""Parse fairy-tale markdown files from the story/ directory."""

from pathlib import Path

from app.config import settings
from app.sentence import split_sentences


def _parse_story(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    lines = text.strip().splitlines()

    title = path.stem
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("제목:"):
            title = stripped[len("제목:"):].strip()
            break

    sentences = split_sentences(text)

    # body = everything except the title line
    body_lines = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("제목:"):
            continue
        body_lines.append(line)
    body = "\n".join(body_lines).strip()

    return {
        "id": path.stem,
        "title": title,
        "body": body,
        "sentences": sentences,
        "sentence_count": len(sentences),
    }


def list_stories() -> list[dict]:
    stories = []
    for md in sorted(settings.story_dir.glob("*.md")):
        info = _parse_story(md)
        stories.append({
            "id": info["id"],
            "title": info["title"],
            "sentence_count": info["sentence_count"],
        })
    return stories


def get_story(story_id: str) -> dict | None:
    # Try exact match first, then fuzzy match for typos like stroy4
    path = settings.story_dir / f"{story_id}.md"
    if path.exists():
        return _parse_story(path)

    # Fallback: search for files containing the id
    for md in settings.story_dir.glob("*.md"):
        if md.stem == story_id:
            return _parse_story(md)

    return None
