"""The only facts the writer may use: catalog products and company information."""

import html
import re

MAX_PRODUCTS = 40
DESCRIPTION_CHARS = 600


def _plain(text: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())


def build_sources(products: list[dict], company: dict) -> list[dict]:
    sources = []
    for p in sorted(products, key=lambda p: p["id"])[:MAX_PRODUCTS]:
        lines = [_plain(p["name"])]
        lines += [f"{a['name']}: {', '.join(a['values'])}" for a in p.get("attributes", [])]
        description = _plain(p.get("description", ""))[:DESCRIPTION_CHARS]
        if description:
            lines.append(description)
        sources.append({"id": f"SP-{p['id']}", "text": "\n".join(lines), "internal": True})
    if company.get("brand"):
        lines = [f"Thương hiệu: {company['brand']}"]
        if company.get("contact"):
            lines.append(f"Liên hệ: {company['contact']}")
        sources.append({"id": "CTY", "text": "\n".join(lines), "internal": True})
    return sources


def build_brief(article: dict, company: dict, used: list[dict], locked: list[str]) -> dict:
    """What the outline rules are given besides the sources (OutlineBriefSchema)."""
    return {
        "intent": article["intent"],
        "pageType": article["page_type"],
        "requiredIdeas": [],
        "paa": article["questions"],
        "secondaryKeywords": article["secondary"],
        "competitorWordCounts": [],
        "usedFocusKeywords": used,
        "lockedHeadings": locked,
        "hasContactChannel": bool(company.get("contact")),
    }
