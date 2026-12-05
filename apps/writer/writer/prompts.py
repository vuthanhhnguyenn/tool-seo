import hashlib
from dataclasses import dataclass
from pathlib import Path

PROMPT_DIR = Path(__file__).resolve().parents[1] / "prompts"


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
    version = hashlib.sha256((text + instruction).encode()).hexdigest()[:8]
    return Prompt(task or name, text, version, instruction)
