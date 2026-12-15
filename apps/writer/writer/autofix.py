"""Compare rule reports before and after a single automatic edit."""

def finding_keys(report: dict, levels: set[str]) -> set[tuple[str, str | None]]:
    return {(item["ruleId"], item.get("quote")) for item in report["findings"] if item["level"] in levels}


def auto_fixed(before: dict, after: dict) -> dict:
    resolved = finding_keys(before, {"W", "H", "B"}) - finding_keys(after, {"W", "H", "B"})
    return {"count": len(resolved), "ruleIds": sorted({rule_id for rule_id, _ in resolved})}
