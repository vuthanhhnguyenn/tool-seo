"""Source markers such as ⟦SP-12⟧: the model writes them, code turns them into claims."""

import re

MARKER = re.compile(r"⟦([^⟦⟧]*)⟧")
# Same boundary as the rule engine (core/rules/text/normalize.ts), so claim sentences match.
BOUNDARY = re.compile(r"((?<=[.!?…])\s+)")


def _clean(piece: str) -> str:
    piece = MARKER.sub("", piece)
    # An unfinished marker disappears with the id stuck to it; a lone closing bracket just goes.
    piece = re.sub(r"⟦[^\s⟧.!?…]*", "", piece).replace("⟧", "")
    piece = re.sub(r"[ \t]{2,}", " ", piece)
    return re.sub(r"[ \t]+(?=[.,;:!?…]|$)", "", piece)


def parse_markers(text: str, allowed: set[str]) -> tuple[str, list[dict]]:
    """Returns the text without markers and one claim per marker with an allowed source id."""
    # A marker written after the full stop is moved in front of it, into its sentence.
    text = re.sub(r"([.!?…])((?:[ \t]*⟦[^⟦⟧]*⟧)+)", r"\2\1", text)
    out, claims = [], []
    for index, piece in enumerate(BOUNDARY.split(text)):
        if index % 2:  # the whitespace between two sentences
            out.append(piece)
            continue
        clean = _clean(piece)
        out.append(clean)
        sentence = clean.strip()
        if not sentence:
            continue
        for source_id in dict.fromkeys(m.strip() for m in MARKER.findall(piece)):
            if source_id in allowed:
                claims.append({"sentence": sentence, "sourceId": source_id})
    return "".join(out).strip(), claims


def strip_markers_for_display(text: str) -> str:
    return parse_markers(text, set())[0]
