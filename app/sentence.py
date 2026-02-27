"""Korean sentence splitter for fairy-tale texts."""

import re


def split_sentences(text: str) -> list[str]:
    """Split Korean text into sentences.

    Rules:
    - Skip lines starting with '제목:' and blank lines.
    - Split on sentence-ending punctuation (.!?) but NOT inside quotes.
    - Merge trailing closing quotes onto the preceding sentence.
    """
    lines = text.strip().splitlines()
    body_parts: list[str] = []
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("제목:"):
            continue
        body_parts.append(stripped)

    body = " ".join(body_parts)

    sentences: list[str] = []
    current: list[str] = []
    in_quote = False

    for ch in body:
        current.append(ch)
        if ch == '\u201c':  # curly opening quote
            in_quote = True
        elif ch == '\u201d':  # curly closing quote
            in_quote = False
        elif ch == '"':  # straight double quote — toggle
            in_quote = not in_quote
        elif ch in '.!?' and not in_quote:
            sentence = ''.join(current).strip()
            if sentence:
                sentences.append(sentence)
            current = []

    # Remaining text
    leftover = ''.join(current).strip()
    if leftover:
        sentences.append(leftover)

    return sentences


if __name__ == "__main__":
    from pathlib import Path

    story_dir = Path(__file__).resolve().parent.parent / "story"
    for md in sorted(story_dir.glob("*.md")):
        text = md.read_text(encoding="utf-8")
        sents = split_sentences(text)
        print(f"\n{'='*60}")
        print(f"[{md.name}] {len(sents)} sentences")
        print(f"{'='*60}")
        for i, s in enumerate(sents, 1):
            print(f"  {i:3d}. {s[:80]}{'...' if len(s)>80 else ''}")
