import hashlib
import re
from dataclasses import dataclass
from pathlib import Path

from writer.be_client import BeError

PROMPT_DIR = Path(__file__).resolve().parents[1] / "prompts"
RULE_VERSION_PREFIX = "Cấu hình rule hiện hành "


def writing_rule_packet(be, phase: str) -> list[str]:
    """Read one version of the rule levels for the whole writing request."""
    try:
        config = be.writing_config(phase)
    except BeError:
        return []
    version = config.get("ruleSetVersion") if isinstance(config, dict) else None
    if not isinstance(version, str) or not re.fullmatch(r"[a-f0-9]{12}", version):
        return []
    rules = config.get("rules")
    if not isinstance(rules, list):
        return []
    statuses = []
    for rule in rules:
        if not isinstance(rule, dict) or not re.fullmatch(r"[A-Z0-9-]+", str(rule.get("id", ""))):
            continue
        level = rule.get("level")
        if level in ("H", "B", "W") and isinstance(rule.get("enabled"), bool):
            statuses.append(f"{rule['id']}: {level if rule['enabled'] else 'đã tắt'}")
    return [
        f"{RULE_VERSION_PREFIX}{version}\n"
        "Dùng mức hiện hành cho các quy tắc được nêu trong chỉ dẫn. "
        "Mức W chỉ là gợi ý. Không áp dụng các mã đã tắt.\n" + ", ".join(statuses)
    ]


@dataclass(frozen=True)
class Prompt:
    name: str
    text: str
    version: str
    # Short instruction of one task, sent after the data; the system text stays shared and cached.
    task: str = ""


def load_prompt(name: str, directory: Path = PROMPT_DIR, task: str | None = None) -> Prompt:
    text = (directory / f"{name}.md").read_text(encoding="utf-8")
    instruction = (directory / f"task-{task}.md").read_text(encoding="utf-8").strip() if task else ""
    rendered = f"{text}\n\n{instruction}" if instruction else text
    version = prompt_version(rendered)
    return Prompt(task or name, text, version, instruction)


def prompt_version(rendered: str) -> str:
    """Return the full SHA-256 of the effective prompt instructions."""
    return hashlib.sha256(rendered.encode("utf-8")).hexdigest()
